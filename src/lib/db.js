// Forge SQL storage: contracts, evidence and an append-only audit trail.
import { sql, migrationRunner } from '@forge/sql';

const MIGRATIONS = [
  [
    'v001_contracts',
    `CREATE TABLE IF NOT EXISTS dg_contracts (
      issue_key VARCHAR(64) PRIMARY KEY,
      issue_id VARCHAR(32),
      version VARCHAR(16) NOT NULL,
      revision INT NOT NULL DEFAULT 1,
      criteria_json TEXT NOT NULL,
      source VARCHAR(16),
      issue_criteria_count INT NOT NULL DEFAULT 0,
      override_version VARCHAR(16),
      override_by VARCHAR(128),
      override_reason TEXT,
      override_at BIGINT,
      updated_at BIGINT NOT NULL
    )`,
  ],
  [
    'v002_evidence',
    `CREATE TABLE IF NOT EXISTS dg_evidence (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      issue_key VARCHAR(64) NOT NULL,
      criterion_id VARCHAR(8) NOT NULL,
      contract_version VARCHAR(16) NOT NULL,
      kind VARCHAR(16) NOT NULL,
      summary TEXT NOT NULL,
      output TEXT,
      exit_code INT,
      failing TINYINT NOT NULL DEFAULT 0,
      trust VARCHAR(16) NOT NULL,
      commit_sha VARCHAR(64),
      submitted_by VARCHAR(128),
      via VARCHAR(16) NOT NULL,
      created_at BIGINT NOT NULL,
      review_state VARCHAR(16) NOT NULL DEFAULT 'none',
      review_reason TEXT,
      reviewed_by VARCHAR(128),
      reviewed_at BIGINT,
      INDEX idx_ev_issue (issue_key)
    )`,
  ],
  [
    'v003_audit',
    `CREATE TABLE IF NOT EXISTS dg_audit (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      issue_key VARCHAR(64) NOT NULL,
      at BIGINT NOT NULL,
      actor VARCHAR(128),
      via VARCHAR(16),
      event VARCHAR(32) NOT NULL,
      detail TEXT,
      INDEX idx_audit_issue (issue_key)
    )`,
  ],
];

let schemaReady = null;

// Run migrations once per warm runtime. The scheduled trigger also calls this,
// but we do not want the first tool call after install to fail while waiting for it.
export function ensureSchema() {
  if (!schemaReady) {
    let runner = migrationRunner;
    for (const [name, stmt] of MIGRATIONS) runner = runner.enqueue(name, stmt);
    schemaReady = runner.run().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

export async function runMigrations() {
  await ensureSchema();
  return { ok: true };
}

const q = async (query, ...params) => {
  await ensureSchema();
  const res = await sql.prepare(query).bindParams(...params).execute();
  return res.rows;
};

const toContract = (r) =>
  r && {
    issueKey: r.issue_key,
    issueId: r.issue_id,
    version: r.version,
    revision: Number(r.revision),
    criteria: JSON.parse(r.criteria_json),
    source: r.source,
    issueCriteriaCount: Number(r.issue_criteria_count),
    override: r.override_version
      ? { version: r.override_version, by: r.override_by, reason: r.override_reason, at: Number(r.override_at) }
      : null,
    updatedAt: Number(r.updated_at),
  };

const toEvidence = (r) => ({
  id: Number(r.id),
  issueKey: r.issue_key,
  criterionId: r.criterion_id,
  contractVersion: r.contract_version,
  kind: r.kind,
  summary: r.summary,
  output: r.output,
  exitCode: r.exit_code === null ? null : Number(r.exit_code),
  failing: !!Number(r.failing),
  trust: r.trust,
  commitSha: r.commit_sha,
  submittedBy: r.submitted_by,
  via: r.via,
  createdAt: Number(r.created_at),
  reviewState: r.review_state,
  reviewReason: r.review_reason,
  reviewedBy: r.reviewed_by,
  reviewedAt: r.reviewed_at === null ? null : Number(r.reviewed_at),
});

export async function getContract(issueKey) {
  const rows = await q('SELECT * FROM dg_contracts WHERE issue_key = ?', issueKey);
  return toContract(rows[0]);
}

export async function insertContract(issueKey, issueId, built, now = Date.now()) {
  await q(
    `INSERT INTO dg_contracts (issue_key, issue_id, version, revision, criteria_json, source, issue_criteria_count, updated_at)
     VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
    issueKey, issueId, built.version, JSON.stringify(built.criteria), built.source, built.issueCriteriaCount, now
  );
}

export async function updateContract(issueKey, built, revision, now = Date.now()) {
  // A new version clears any override: overrides are given for one exact contract.
  await q(
    `UPDATE dg_contracts SET version = ?, revision = ?, criteria_json = ?, source = ?, issue_criteria_count = ?,
       override_version = NULL, override_by = NULL, override_reason = NULL, override_at = NULL, updated_at = ?
     WHERE issue_key = ?`,
    built.version, revision, JSON.stringify(built.criteria), built.source, built.issueCriteriaCount, now, issueKey
  );
}

export async function setOverride(issueKey, version, by, reason, now = Date.now()) {
  await q(
    'UPDATE dg_contracts SET override_version = ?, override_by = ?, override_reason = ?, override_at = ? WHERE issue_key = ?',
    version, by, reason, now, issueKey
  );
}

export async function clearOverride(issueKey) {
  await q('UPDATE dg_contracts SET override_version = NULL, override_by = NULL, override_reason = NULL, override_at = NULL WHERE issue_key = ?', issueKey);
}

export async function listEvidence(issueKey) {
  const rows = await q('SELECT * FROM dg_evidence WHERE issue_key = ? ORDER BY created_at DESC, id DESC LIMIT 500', issueKey);
  return rows.map(toEvidence);
}

export async function getEvidence(id) {
  const rows = await q('SELECT * FROM dg_evidence WHERE id = ?', Number(id));
  return rows[0] ? toEvidence(rows[0]) : null;
}

export async function insertEvidence(issueKey, criterionId, version, e, submittedBy, via, now = Date.now()) {
  const res = await q(
    `INSERT INTO dg_evidence (issue_key, criterion_id, contract_version, kind, summary, output, exit_code, failing, trust, commit_sha, submitted_by, via, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    issueKey, criterionId, version, e.kind, e.summary, e.output || null, e.exitCode, e.failing ? 1 : 0, e.trust, e.commitSha, submittedBy, via, now
  );
  return res.insertId;
}

export async function reviewEvidence(id, state, reason, by, now = Date.now()) {
  await q(
    'UPDATE dg_evidence SET review_state = ?, review_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?',
    state, reason || null, by, now, Number(id)
  );
}

export async function audit(issueKey, actor, via, event, detail, now = Date.now()) {
  await q(
    'INSERT INTO dg_audit (issue_key, at, actor, via, event, detail) VALUES (?, ?, ?, ?, ?, ?)',
    issueKey, now, actor, via, event, typeof detail === 'string' ? detail : JSON.stringify(detail)
  );
}

export async function listAudit(issueKey, limit = 30) {
  const rows = await q(`SELECT * FROM dg_audit WHERE issue_key = ? ORDER BY at DESC, id DESC LIMIT ${Number(limit) | 0}`, issueKey);
  return rows.map((r) => ({ id: Number(r.id), at: Number(r.at), actor: r.actor, via: r.via, event: r.event, detail: r.detail }));
}

export async function listContractsByKeys(keys) {
  if (!keys.length) return [];
  const rows = await q(`SELECT * FROM dg_contracts WHERE issue_key IN (${keys.map(() => '?').join(',')})`, ...keys);
  return rows.map(toContract);
}
