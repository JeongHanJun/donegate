import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContract } from '../src/lib/criteria.js';
import { evaluate, normaliseEvidence, verdictText } from '../src/lib/gate.js';

const contract = buildContract('Acceptance criteria:\n- Declined card shows inline error\n- Retry keeps idempotency key');
let id = 0;
const ev = (criterionId, input, extra = {}) => ({
  id: ++id,
  criterionId,
  contractVersion: contract.version,
  createdAt: id,
  reviewState: 'none',
  ...normaliseEvidence(input),
  ...extra,
});
const testRun = { kind: 'test', summary: 'unit tests', output: 'Tests: 12 passed, 12 total\nTime: 1.2s' };

test('nothing submitted is RED and lists every criterion', () => {
  const v = evaluate(contract, []);
  assert.equal(v.status, 'RED');
  assert.equal(v.passes, false);
  assert.deepEqual(v.blocking, ['C1', 'C2', 'T1']);
  assert.match(verdictText('KAN-1', v), /BLOCKED \(0\/3/);
});

test('notes alone are AMBER, not GREEN', () => {
  const v = evaluate(contract, [
    ev('C1', { kind: 'note', summary: 'I checked it' }),
    ev('C2', { kind: 'note', summary: 'done' }),
    ev('T1', testRun),
  ]);
  assert.equal(v.status, 'AMBER');
  assert.equal(v.passes, false);
  assert.deepEqual(v.needsReview, ['C1', 'C2']);
});

test('output for every criterion is GREEN', () => {
  const v = evaluate(contract, [ev('C1', testRun), ev('C2', { ...testRun, kind: 'command' }), ev('T1', testRun)]);
  assert.equal(v.status, 'GREEN');
  assert.equal(v.passes, true);
});

test('failing output is caught by text or exit code', () => {
  assert.equal(normaliseEvidence({ kind: 'test', summary: 's', output: 'Tests: 1 failed, 11 passed' }).failing, true);
  assert.equal(normaliseEvidence({ kind: 'command', summary: 's', output: 'ok ok ok ok ok', exitCode: 2 }).failing, true);
  assert.equal(normaliseEvidence({ kind: 'test', summary: 's', output: '0 failed, 3 passed' }).failing, false);
  const v = evaluate(contract, [ev('C1', { kind: 'test', summary: 's', output: 'FAIL src/pay.test.ts\n 1 failed' }), ev('C2', testRun), ev('T1', testRun)]);
  assert.equal(v.status, 'RED');
  assert.deepEqual(v.blocking, ['C1']);
});

test('reviewer verify upgrades a note; reject blocks with reason', () => {
  const verified = evaluate(contract, [ev('C1', { kind: 'note', summary: 'manual QA' }, { reviewState: 'verified' }), ev('C2', testRun), ev('T1', testRun)]);
  assert.equal(verified.status, 'GREEN');
  const rejected = evaluate(contract, [ev('C1', testRun, { reviewState: 'rejected', reviewReason: 'test does not cover declined cards' }), ev('C2', testRun), ev('T1', testRun)]);
  assert.equal(rejected.status, 'RED');
  assert.match(verdictText('KAN-1', rejected), /C1 was rejected: "test does not cover declined cards"/);
});

test('newer evidence after a rejection counts again', () => {
  const v = evaluate(contract, [
    ev('C1', testRun, { reviewState: 'rejected', reviewReason: 'wrong test' }),
    ev('C1', testRun),
    ev('C2', testRun),
    ev('T1', testRun),
  ]);
  assert.equal(v.status, 'GREEN');
});

test('evidence for an older contract version is stale', () => {
  const v = evaluate(contract, [ev('C1', testRun, { contractVersion: 'old' }), ev('C2', testRun), ev('T1', testRun)]);
  assert.equal(v.status, 'RED');
  assert.equal(v.staleEvidence, 1);
});

test('override only applies to the version it was given for', () => {
  const withOverride = { ...contract, override: { version: contract.version, by: 'x', reason: 'hotfix' } };
  assert.equal(evaluate(withOverride, []).passes, true);
  assert.equal(evaluate({ ...contract, override: { version: 'old', reason: 'x' } }, []).passes, false);
});

test('issue without acceptance criteria is RED even with team rule proven', () => {
  const empty = buildContract('Investigate slowness');
  const v = evaluate(empty, [{ id: 99, criterionId: 'T1', contractVersion: empty.version, createdAt: 1, reviewState: 'none', ...normaliseEvidence(testRun) }]);
  assert.equal(v.status, 'RED');
  assert.match(verdictText('KAN-2', v), /no acceptance criteria/);
});

test('bad input gives agent-readable errors', () => {
  assert.throws(() => normaliseEvidence({ kind: 'vibes', summary: 'x' }), /kind must be one of/);
  assert.throws(() => normaliseEvidence({ kind: 'test' }), /summary is required/);
});
