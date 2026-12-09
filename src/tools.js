// Action handlers. The same functions back the rovo:mcp tools (external coding agents)
// and the Rovo agent inside Jira.
import * as svc from './lib/service.js';

function actorOf(payload, context) {
  return context?.principal?.accountId || payload?.context?.accountId || null;
}

// Rovo passes the agent id in payload.context; calls from external MCP clients do not.
// The value is stored with evidence and audit rows, so the panel can say "via MCP" or "via Rovo".
function viaOf(payload) {
  return payload?.context?.agentId ? 'rovo' : 'mcp';
}

function issueKeyOf(payload) {
  return payload.issueKey || payload.context?.jira?.issueKey || payload.context?.issueKey || null;
}

// Errors the caller can fix come back as a normal answer with ok:false, so the agent reads and corrects.
async function guarded(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof svc.UserError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: `DoneGate internal error: ${e.message}` };
  }
}

function requireActor(actor) {
  if (!actor) throw new svc.UserError('DoneGate could not identify the calling user');
}

function requireKey(key) {
  if (!key) throw new svc.UserError('issueKey is required (for example KAN-12)');
}

function contractView(state) {
  const { issue, contract, verdict } = state;
  return {
    issueKey: issue.key,
    summary: issue.summary,
    status: issue.status,
    contract: { revision: contract.revision, version: contract.version, source: contract.source },
    gate: verdict.status,
    passes: verdict.passes,
    satisfied: `${verdict.satisfied}/${verdict.total}`,
    criteria: verdict.criteria.map((c) => ({
      id: c.id,
      text: c.text,
      scope: c.kind,
      state: c.state,
      ...(c.latest
        ? {
            latestEvidence: {
              id: c.latest.id,
              kind: c.latest.kind,
              summary: c.latest.summary,
              commitSha: c.latest.commitSha || undefined,
              review: c.latest.reviewState,
              rejectionReason: c.latest.reviewState === 'rejected' ? c.latest.reviewReason : undefined,
            },
          }
        : {}),
    })),
    staleEvidence: verdict.staleEvidence || undefined,
    override: verdict.override ? { reason: verdict.override.reason } : undefined,
  };
}

function nextStep(state) {
  const v = state.verdict;
  if (v.passes) return 'Gate passed. You may transition the issue to Done.';
  if (v.noIssueCriteria) return 'The issue has no acceptance criteria. Ask the reviewer (ask_reviewer) to add them; do not invent your own.';
  const todo = v.criteria.filter((c) => c.state !== 'proven' && c.state !== 'verified').map((c) => c.id);
  return `Work on ${todo.join(', ')}. For each, run a check and call submit_evidence with kind=test or command and the real output. Then call request_gate.`;
}

export async function getWorkContract(payload, context) {
  return guarded(async () => {
    const actor = actorOf(payload, context);
    requireActor(actor);
    const key = issueKeyOf(payload);
    requireKey(key);
    const state = await svc.getState(key, actor, viaOf(payload));
    return { ok: true, ...contractView(state), next: nextStep(state) };
  });
}

export async function submitEvidence(payload, context) {
  return guarded(async () => {
    const actor = actorOf(payload, context);
    requireActor(actor);
    const key = issueKeyOf(payload);
    requireKey(key);
    const r = await svc.submitEvidence(
      key,
      payload.criterionId,
      { kind: payload.kind, summary: payload.summary, output: payload.output, exitCode: payload.exitCode, commitSha: payload.commitSha },
      actor,
      viaOf(payload)
    );
    const note = r.failing
      ? 'This output shows a failure, so the criterion is blocking. Fix it and submit new evidence.'
      : r.criterionState === 'attested'
        ? 'Recorded as a claim only. Attach real test or command output, or a reviewer must verify it.'
        : 'Recorded.';
    return {
      ok: true,
      evidenceId: r.evidenceId,
      criterion: r.criterion,
      criterionState: r.criterionState,
      note: r.truncated ? `${note} Output was long and only the last 4000 characters were kept.` : note,
      gate: r.state.verdict.status,
      satisfied: `${r.state.verdict.satisfied}/${r.state.verdict.total}`,
    };
  });
}

export async function requestGate(payload, context) {
  return guarded(async () => {
    const actor = actorOf(payload, context);
    requireActor(actor);
    const key = issueKeyOf(payload);
    requireKey(key);
    const state = await svc.getState(key, actor, viaOf(payload));
    return {
      ok: true,
      issueKey: state.issue.key,
      gate: state.verdict.status,
      passes: state.verdict.passes,
      verdict: state.text,
      blocking: state.verdict.blocking,
      needsReview: state.verdict.needsReview,
      next: nextStep(state),
    };
  });
}

export async function askReviewer(payload, context) {
  return guarded(async () => {
    const actor = actorOf(payload, context);
    requireActor(actor);
    const key = issueKeyOf(payload);
    requireKey(key);
    const r = await svc.askReviewer(key, payload.question, actor, viaOf(payload));
    return { ok: true, ...r, next: 'Wait for the reviewer to answer in the issue comments or to update the acceptance criteria.' };
  });
}

export async function listMyContracts(payload, context) {
  return guarded(async () => {
    const actor = actorOf(payload, context);
    requireActor(actor);
    const items = await svc.listMine(actor, payload.includeUnassigned === true || payload.includeUnassigned === 'true');
    const waiting = items.filter((i) => i.gate === 'AMBER').length;
    const blocked = items.filter((i) => i.gate === 'RED').length;
    return {
      ok: true,
      count: items.length,
      summary: `Of ${items.length} open issues checked: ${waiting} waiting for a reviewer (AMBER), ${blocked} blocked (RED), ${items.filter((i) => i.gate === 'NOT_STARTED').length} without a DoneGate contract yet`,
      issues: items,
    };
  });
}

// Evidence trail for one issue: every submission, review decision and gate check.
// Used by the Rovo agent and exposed over MCP so an agent can read why a reviewer rejected something.
export async function getEvidenceTrail(payload, context) {
  return guarded(async () => {
    const actor = actorOf(payload, context);
    requireActor(actor);
    const key = issueKeyOf(payload);
    requireKey(key);
    const state = await svc.getState(key, actor, viaOf(payload), { withAudit: true });
    return {
      ok: true,
      ...contractView(state),
      verdict: state.text,
      evidence: state.evidence
        .filter((e) => e.contractVersion === state.contract.version)
        .slice(0, 30)
        .map((e) => ({
          id: e.id,
          criterion: e.criterionId,
          kind: e.kind,
          summary: e.summary,
          trust: e.trust,
          failing: e.failing,
          review: e.reviewState,
          reason: e.reviewReason || undefined,
          commitSha: e.commitSha || undefined,
          at: new Date(e.createdAt).toISOString(),
        })),
      audit: state.audit.slice(0, 15).map((a) => `${new Date(a.at).toISOString()} ${a.event} (${a.via}) ${a.detail || ''}`.trim()),
    };
  });
}
