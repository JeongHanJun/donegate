// Deterministic gate: given a contract and its evidence, decide whether the issue may be called done.
// No model calls here. The same inputs always give the same verdict.

export const EVIDENCE_KINDS = ['test', 'command', 'diff', 'ci', 'link', 'note'];
const OUTPUT_KINDS = new Set(['test', 'command', 'diff', 'ci']);
const MAX_OUTPUT = 4000;

// Output that clearly reports failures. Kept conservative to avoid false alarms.
const FAILURE_RE = [
  /\b[1-9]\d*\s+(failed|failing|failures?)\b/i,
  /^\s*FAIL\b/m,
  /\bTests?:\s.*\b[1-9]\d*\s+failed/i,
  /\bBUILD FAILED\b/,
  /\bAssertionError\b/,
];

export function looksFailing(output, exitCode) {
  if (exitCode !== undefined && exitCode !== null && exitCode !== '' && Number(exitCode) !== 0) return true;
  if (!output) return false;
  return FAILURE_RE.some((re) => re.test(output));
}

// Normalise and classify one evidence submission. Throws on bad input with a message meant for agents.
export function normaliseEvidence(input) {
  const kind = String(input.kind || 'note').toLowerCase().trim();
  if (!EVIDENCE_KINDS.includes(kind)) {
    throw new Error(`kind must be one of ${EVIDENCE_KINDS.join(', ')} (got "${input.kind}")`);
  }
  const summary = String(input.summary || '').trim().slice(0, 500);
  if (!summary) throw new Error('summary is required: one sentence saying what you checked and how');
  let output = String(input.output || '');
  const truncated = output.length > MAX_OUTPUT;
  // Keep the end of long logs: test runners print the totals last.
  if (truncated) output = '[...truncated...]\n' + output.slice(-MAX_OUTPUT);
  const exitCode = input.exitCode === undefined || input.exitCode === null || input.exitCode === '' ? null : Number(input.exitCode);
  const failing = OUTPUT_KINDS.has(kind) && looksFailing(output, exitCode);
  const trust = OUTPUT_KINDS.has(kind) && output.trim().length >= 10 ? 'output' : 'attested';
  const commitSha = String(input.commitSha || '').trim().slice(0, 64) || null;
  return { kind, summary, output, exitCode, failing, trust, commitSha, truncated };
}

export const STATE_LABEL = {
  missing: 'No evidence',
  attested: 'Claimed, needs reviewer',
  proven: 'Proven by output',
  verified: 'Verified by reviewer',
  failing: 'Evidence shows failure',
  rejected: 'Rejected by reviewer',
};

function criterionState(evidence) {
  if (!evidence.length) return 'missing';
  const latest = evidence[0];
  if (latest.reviewState === 'rejected') return 'rejected';
  if (latest.reviewState === 'verified') return 'verified';
  if (latest.failing) return 'failing';
  return latest.trust === 'output' ? 'proven' : 'attested';
}

// contract: { version, criteria: [{id,text,kind}], issueCriteriaCount, override? }
// evidence: all rows for the issue (any version), each with createdAt.
export function evaluate(contract, evidence) {
  const current = evidence
    .filter((e) => e.contractVersion === contract.version)
    .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
  const stale = evidence.length - current.length;

  const criteria = contract.criteria.map((c) => {
    const ev = current.filter((e) => e.criterionId === c.id);
    const state = criterionState(ev);
    const latest = ev[0] || null;
    return { ...c, state, label: STATE_LABEL[state], latest, evidenceCount: ev.length };
  });

  const count = (s) => criteria.filter((c) => c.state === s).length;
  const blocking = criteria.filter((c) => ['missing', 'rejected', 'failing'].includes(c.state));
  const needsReview = criteria.filter((c) => c.state === 'attested');
  const noIssueCriteria = !contract.issueCriteriaCount;

  let status = 'GREEN';
  if (noIssueCriteria || blocking.length) status = 'RED';
  else if (needsReview.length) status = 'AMBER';

  const overrideValid = !!(contract.override && contract.override.version === contract.version);
  const passes = status === 'GREEN' || overrideValid;

  return {
    status,
    passes,
    overridden: overrideValid && status !== 'GREEN',
    override: overrideValid ? contract.override : null,
    version: contract.version,
    total: criteria.length,
    satisfied: count('proven') + count('verified'),
    counts: {
      missing: count('missing'),
      attested: count('attested'),
      proven: count('proven'),
      verified: count('verified'),
      failing: count('failing'),
      rejected: count('rejected'),
    },
    noIssueCriteria,
    staleEvidence: stale,
    criteria,
    blocking: blocking.map((c) => c.id),
    needsReview: needsReview.map((c) => c.id),
  };
}

// One short paragraph an agent (or a Jira error banner) can act on.
export function verdictText(issueKey, v) {
  if (v.passes && v.overridden) {
    return `${issueKey}: gate overridden by a reviewer (reason: ${v.override.reason}). Transition allowed.`;
  }
  if (v.status === 'GREEN') return `${issueKey}: PASSED. All ${v.total} criteria are proven or verified. You may move it to Done.`;
  const parts = [];
  if (v.noIssueCriteria) parts.push('the issue has no acceptance criteria (add an "Acceptance criteria" section to the description)');
  for (const c of v.criteria) {
    if (c.state === 'missing') parts.push(`${c.id} has no evidence`);
    if (c.state === 'failing') parts.push(`${c.id} evidence shows a failure`);
    if (c.state === 'rejected') parts.push(`${c.id} was rejected: "${c.latest.reviewReason || 'no reason given'}"`);
  }
  for (const c of v.criteria) if (c.state === 'attested') parts.push(`${c.id} is only claimed (attach test or command output, or wait for a reviewer)`);
  return `${issueKey}: BLOCKED (${v.satisfied}/${v.total} criteria satisfied). ${parts.join('; ')}.`;
}
