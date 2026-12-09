// Core DoneGate operations shared by the MCP tools, the Rovo agent, the issue panel and the workflow validator.
import { kvs } from '@forge/kvs';
import * as db from './db.js';
import * as jira from './jira.js';
import { buildContract, DEFAULT_TEAM_RULES } from './criteria.js';
import { evaluate, normaliseEvidence, verdictText } from './gate.js';

const { UserError } = jira;
export { UserError };

export async function getTeamRules() {
  try {
    const v = await kvs.get('teamRules');
    return Array.isArray(v) ? v : DEFAULT_TEAM_RULES;
  } catch {
    return DEFAULT_TEAM_RULES;
  }
}

export async function setTeamRules(rules) {
  const clean = (rules || []).map((r) => String(r).trim()).filter(Boolean).slice(0, 10);
  await kvs.set('teamRules', clean);
  return clean;
}

// Build the contract from the live description and persist it. If the criteria changed since
// the last read, bump the revision: evidence for the old version becomes stale automatically.
export async function syncContract(issueKey, actor, via) {
  const issue = await jira.getIssue(issueKey);
  // Agents call as the app, so check that the human behind the agent can see this issue.
  if (via === 'mcp' || via === 'rovo' || via === 'agent') await jira.requirePermission(actor, issue, 'BROWSE_PROJECTS', 'view this issue', via === 'panel');
  const built = buildContract(issue.description, await getTeamRules());
  let stored = await db.getContract(issue.key);
  if (!stored) {
    await db.insertContract(issue.key, issue.id, built);
    await db.audit(issue.key, actor, via, 'contract.created', `v${built.version} with ${built.criteria.length} criteria (${built.source})`);
  } else if (stored.version !== built.version) {
    const revision = stored.revision + 1;
    await db.updateContract(issue.key, built, revision);
    await db.audit(issue.key, actor, via, 'contract.changed', `rev ${stored.revision} -> ${revision}; earlier evidence is now stale`);
  }
  stored = await db.getContract(issue.key);
  return { issue, contract: stored };
}

export async function getState(issueKey, actor, via, { withAudit = false } = {}) {
  const { issue, contract } = await syncContract(issueKey, actor, via);
  const evidence = await db.listEvidence(issue.key);
  const verdict = evaluate(contract, evidence);
  const auditTrail = withAudit ? await db.listAudit(issue.key) : undefined;
  return { issue, contract, evidence, verdict, audit: auditTrail, text: verdictText(issue.key, verdict) };
}

export async function submitEvidence(issueKey, criterionId, input, actor, via) {
  const issue = await jira.getIssue(issueKey);
  await jira.requirePermission(actor, issue, 'EDIT_ISSUES', 'submit evidence', via === 'panel');
  const { contract } = await syncContract(issue.key, actor, via);
  const cid = String(criterionId || '').trim().toUpperCase();
  const criterion = contract.criteria.find((c) => c.id === cid);
  if (!criterion) {
    throw new UserError(`${issue.key} has no criterion "${criterionId}". Valid ids: ${contract.criteria.map((c) => c.id).join(', ')}`);
  }
  const e = normaliseEvidence(input);
  const id = await db.insertEvidence(issue.key, cid, contract.version, e, actor, via);
  await db.audit(issue.key, actor, via, 'evidence.submitted', `${cid} #${id} ${e.kind}${e.failing ? ' (failing)' : ''} trust=${e.trust}${e.commitSha ? ' @' + e.commitSha.slice(0, 10) : ''}`);
  const state = await getState(issue.key, actor, via);
  const c = state.verdict.criteria.find((x) => x.id === cid);
  return { evidenceId: id, criterion: cid, criterionState: c.state, failing: e.failing, truncated: e.truncated, state };
}

export async function review(issueKey, evidenceId, decision, reason, actor, via) {
  const issue = await jira.getIssue(issueKey);
  await jira.requirePermission(actor, issue, 'EDIT_ISSUES', 'review evidence', via === 'panel');
  const ev = await db.getEvidence(evidenceId);
  if (!ev || ev.issueKey !== issue.key) throw new UserError(`Evidence #${evidenceId} does not belong to ${issue.key}`);
  if (!['verified', 'rejected'].includes(decision)) throw new UserError('decision must be verified or rejected');
  const why = String(reason || '').trim().slice(0, 500);
  if (decision === 'rejected' && !why) throw new UserError('A rejection needs a reason the agent can act on');
  await db.reviewEvidence(ev.id, decision, why, actor);
  const self = ev.submittedBy === actor ? ' (self-review)' : '';
  await db.audit(issue.key, actor, via, `evidence.${decision}`, `${ev.criterionId} #${ev.id}${self}${why ? ': ' + why : ''}`);
  return getState(issue.key, actor, via, { withAudit: true });
}

export async function override(issueKey, reason, actor, via) {
  const issue = await jira.getIssue(issueKey);
  await jira.requirePermission(actor, issue, 'ADMINISTER_PROJECTS', 'override the gate (project admins only)', via === 'panel');
  const why = String(reason || '').trim().slice(0, 500);
  if (why.length < 5) throw new UserError('An override needs a reason (at least a few words)');
  const { contract } = await syncContract(issue.key, actor, via);
  await db.setOverride(issue.key, contract.version, actor, why);
  await db.audit(issue.key, actor, via, 'gate.overridden', why);
  return getState(issue.key, actor, via, { withAudit: true });
}

export async function clearOverride(issueKey, actor, via) {
  const issue = await jira.getIssue(issueKey);
  await jira.requirePermission(actor, issue, 'ADMINISTER_PROJECTS', 'clear the override', via === 'panel');
  await db.clearOverride(issue.key);
  await db.audit(issue.key, actor, via, 'gate.override_cleared', '');
  return getState(issue.key, actor, via, { withAudit: true });
}

// Called by the workflow validator. Never throws: an error blocks with a readable message.
export async function gateForTransition(issueKey, actor) {
  try {
    const { verdict, text } = await getState(issueKey, actor, 'workflow');
    await db.audit(issueKey, actor, 'workflow', verdict.passes ? 'transition.allowed' : 'transition.blocked', `${verdict.status} ${verdict.satisfied}/${verdict.total}`);
    return { result: verdict.passes, errorMessage: verdict.passes ? undefined : `DoneGate: ${text}` };
  } catch (e) {
    return { result: false, errorMessage: `DoneGate could not check this issue: ${e.message}` };
  }
}

export async function askReviewer(issueKey, question, actor, via) {
  const issue = await jira.getIssue(issueKey);
  await jira.requirePermission(actor, issue, 'ADD_COMMENTS', 'comment', via === 'panel');
  const q = String(question || '').trim().slice(0, 2000);
  if (!q) throw new UserError('question is required');
  const reviewer = issue.reporter;
  const content = [
    { type: 'text', text: 'DoneGate question from a coding agent working for ' },
    { type: 'mention', attrs: { id: actor } },
    ...(reviewer && reviewer.accountId !== actor ? [{ type: 'text', text: ', for ' }, { type: 'mention', attrs: { id: reviewer.accountId } }] : []),
    { type: 'text', text: ':' },
  ];
  await jira.addComment(issue.key, {
    type: 'doc',
    version: 1,
    content: [
      { type: 'paragraph', content },
      { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: q }] }] },
    ],
  });
  await db.audit(issue.key, actor, via, 'question.asked', q.slice(0, 200));
  return { posted: true, issueKey: issue.key, reviewer: reviewer?.name || null };
}

export async function listMine(actor, includeAll = false) {
  const jql = includeAll
    ? 'statusCategory != Done ORDER BY updated DESC'
    : `assignee = "${actor}" AND statusCategory != Done ORDER BY updated DESC`;
  const issues = await jira.searchIssues(jql, includeAll ? 50 : 20);
  const stored = await db.listContractsByKeys(issues.map((i) => i.key));
  const byKey = new Map(stored.map((c) => [c.issueKey, c]));
  const out = [];
  for (const i of issues) {
    const c = byKey.get(i.key);
    if (!c) {
      out.push({ issueKey: i.key, summary: i.summary, status: i.status, gate: 'NOT_STARTED' });
      continue;
    }
    const v = evaluate(c, await db.listEvidence(i.key));
    out.push({
      issueKey: i.key,
      summary: i.summary,
      status: i.status,
      gate: v.status,
      satisfied: `${v.satisfied}/${v.total}`,
      waitingForReview: v.needsReview.length ? v.needsReview : undefined,
      open: v.blocking.length ? v.blocking : undefined,
    });
  }
  // Issues that need a person first, then blocked ones, then the rest.
  const rank = { AMBER: 0, RED: 1, GREEN: 2, NOT_STARTED: 3 };
  out.sort((a, b) => rank[a.gate] - rank[b.gate]);
  return out.slice(0, 20);
}
