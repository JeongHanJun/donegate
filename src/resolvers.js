// Backend for the Jira issue panel and the admin page.
import * as ResolverModule from '@forge/resolver';
import api, { route } from '@forge/api';
import * as svc from './lib/service.js';

// @forge/resolver is CommonJS; pick the class whichever way the bundler exposes it.
const Resolver = ResolverModule.default?.default || ResolverModule.default || ResolverModule;
const resolver = new Resolver();

const issueKeyOf = (context) => context?.extension?.issue?.key;

function view(state) {
  const { issue, contract, verdict, audit } = state;
  return {
    issueKey: issue.key,
    status: issue.status,
    revision: contract.revision,
    version: contract.version,
    source: contract.source,
    verdict: {
      status: verdict.status,
      passes: verdict.passes,
      overridden: verdict.overridden,
      override: verdict.override,
      satisfied: verdict.satisfied,
      total: verdict.total,
      noIssueCriteria: verdict.noIssueCriteria,
      staleEvidence: verdict.staleEvidence,
      counts: verdict.counts,
      blocking: verdict.blocking,
      needsReview: verdict.needsReview,
    },
    text: state.text,
    criteria: verdict.criteria.map((c) => ({
      id: c.id,
      text: c.text,
      kind: c.kind,
      state: c.state,
      label: c.label,
      evidenceCount: c.evidenceCount,
      latest: c.latest && {
        id: c.latest.id,
        kind: c.latest.kind,
        summary: c.latest.summary,
        output: c.latest.output,
        exitCode: c.latest.exitCode,
        failing: c.latest.failing,
        trust: c.latest.trust,
        commitSha: c.latest.commitSha,
        submittedBy: c.latest.submittedBy,
        via: c.latest.via,
        createdAt: c.latest.createdAt,
        reviewState: c.latest.reviewState,
        reviewReason: c.latest.reviewReason,
        reviewedBy: c.latest.reviewedBy,
      },
    })),
    audit: (audit || []).map((a) => ({ id: a.id, at: a.at, actor: a.actor, via: a.via, event: a.event, detail: a.detail })),
  };
}

async function wrap(fn) {
  try {
    return { ok: true, data: view(await fn()) };
  } catch (e) {
    if (!(e instanceof svc.UserError)) console.error(e);
    return { ok: false, error: e.message };
  }
}

resolver.define('getState', ({ context }) =>
  wrap(() => svc.getState(issueKeyOf(context), context.accountId, 'panel', { withAudit: true }))
);

resolver.define('review', ({ payload, context }) =>
  wrap(() => svc.review(issueKeyOf(context), payload.evidenceId, payload.decision, payload.reason, context.accountId, 'panel'))
);

resolver.define('override', ({ payload, context }) =>
  wrap(() => svc.override(issueKeyOf(context), payload.reason, context.accountId, 'panel'))
);

resolver.define('clearOverride', ({ context }) => wrap(() => svc.clearOverride(issueKeyOf(context), context.accountId, 'panel')));

resolver.define('getTeamRules', async () => ({ ok: true, rules: await svc.getTeamRules() }));

resolver.define('setTeamRules', async ({ payload }) => {
  // The admin page is only shown to Jira admins, but check again here: resolvers can be called directly.
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  const perms = res.ok ? await res.json() : {};
  if (!perms?.permissions?.ADMINISTER?.havePermission) return { ok: false, error: 'Only Jira admins can change team rules' };
  const rules = await svc.setTeamRules(String(payload.text || '').split('\n'));
  return { ok: true, rules };
});

export const handler = resolver.getDefinitions();
