// Function entry points referenced from manifest.yml.
export {
  getWorkContract,
  submitEvidence,
  requestGate,
  askReviewer,
  listMyContracts,
  getEvidenceTrail,
} from './tools.js';
export { handler as panelResolver } from './resolvers.js';
import { gateForTransition } from './lib/service.js';
import { runMigrations } from './lib/db.js';

// jira:workflowValidator: block the transition unless the DoneGate gate passes (or a reviewer overrode it).
export async function validateTransition(payload) {
  const key = payload?.issue?.key;
  const actor = payload?.user?.accountId || null;
  if (!key) return { result: false, errorMessage: 'DoneGate: no issue in validator payload' };
  return gateForTransition(key, actor);
}

// scheduledTrigger: make sure the Forge SQL schema exists soon after install.
export async function migrate() {
  return runMigrations();
}
