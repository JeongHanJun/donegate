import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractCriteria, buildContract } from '../src/lib/criteria.js';

const p = (text, marks) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });
const h = (text, level = 3) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
const ul = (...items) => ({ type: 'bulletList', content: items.map((t) => ({ type: 'listItem', content: [p(t)] })) });
const ol = (...items) => ({ type: 'orderedList', content: items.map((t) => ({ type: 'listItem', content: [p(t)] })) });
const tasks = (...items) => ({
  type: 'taskList',
  content: items.map(([t, done]) => ({ type: 'taskItem', attrs: { state: done ? 'DONE' : 'TODO' }, content: [{ type: 'text', text: t }] })),
});
const doc = (...content) => ({ type: 'doc', version: 1, content });
const texts = (d) => extractCriteria(d).criteria.map((c) => c.text);

const cases = [
  ['1 ADF heading + bullet list', doc(p('Users need to retry failed payments.'), h('Acceptance criteria'), ul('Retry button shows on failed payment', 'Retry uses the same idempotency key', 'Third failure shows support link'), h('Notes'), ul('not a criterion')),
    ['Retry button shows on failed payment', 'Retry uses the same idempotency key', 'Third failure shows support link'], 'section'],
  ['2 bold label paragraph + ordered list', doc(p('Acceptance Criteria', [{ type: 'strong' }]), ol('Export CSV includes all columns', 'Dates are ISO 8601')),
    ['Export CSV includes all columns', 'Dates are ISO 8601'], 'section'],
  ['3 checklist only', doc(p('Clean up the login page'), tasks(['Remove legacy captcha', true], ['Keep SSO button', false])),
    ['Remove legacy captcha', 'Keep SSO button'], 'checklist'],
  ['4 gherkin scenarios without section', doc(p('Given a logged-in user'), p('When they open settings'), p('Then they see the 2FA toggle'), p('Given a user without 2FA'), p('When they enable it'), p('Then a QR code is shown')),
    ['Given a logged-in user When they open settings Then they see the 2FA toggle', 'Given a user without 2FA When they enable it Then a QR code is shown'], 'gherkin'],
  ['5 plain markdown string', '## Goal\nFaster search\n\n## Acceptance criteria\n- p95 latency under 300 ms\n- results cached for 60 s\n\n## Out of scope\n- facets',
    ['p95 latency under 300 ms', 'results cached for 60 s'], 'section'],
  ['6 jira wiki markup', 'h3. Acceptance Criteria\n* Banner hidden for admins\n* Dismiss persists across sessions\nh3. Design\n* figma link',
    ['Banner hidden for admins', 'Dismiss persists across sessions'], 'section'],
  ['7 inline "AC:" line', 'AC: rate limit returns HTTP 429 with Retry-After',
    ['rate limit returns HTTP 429 with Retry-After'], 'section'],
  ['8 "Definition of Done" heading', doc(h('Definition of Done', 2), ul('Docs updated', 'Feature flag removed')),
    ['Docs updated', 'Feature flag removed'], 'section'],
  ['9 no criteria at all', doc(p('Investigate why builds are slow.')), [], 'none'],
  ['10 empty description', null, [], 'none'],
  ['11 duplicates removed', doc(h('Acceptance criteria'), ul('Email is validated', 'email is validated', 'Error shown inline')),
    ['Email is validated', 'Error shown inline'], 'section'],
  ['12 markdown checklist string', 'Tasks:\n- [ ] API returns 404 for unknown id\n- [x] Logs include request id',
    ['API returns 404 for unknown id', 'Logs include request id'], 'checklist'],
  ['13 gherkin inside AC section', doc(h('Acceptance criteria'), p('Scenario: declined card'), p('Given a card that will be declined'), p('When the user pays'), p('Then an inline error is shown')),
    ['Scenario: declined card Given a card that will be declined When the user pays Then an inline error is shown'], 'section'],
  ['14 nested list items flattened', doc(h('Acceptance criteria'), { type: 'bulletList', content: [{ type: 'listItem', content: [p('Upload works'), ul('PNG and JPG accepted', 'Max 5 MB')] }] }),
    ['Upload works', 'PNG and JPG accepted', 'Max 5 MB'], 'section'],
  ['15 trailing punctuation and whitespace cleaned', 'Acceptance criteria:\n-   Button is   disabled while saving.\n- Toast appears;',
    ['Button is disabled while saving', 'Toast appears'], 'section'],
];

for (const [name, input, expected, source] of cases) {
  test(name, () => {
    assert.deepEqual(texts(input), expected);
    assert.equal(extractCriteria(input).source, source);
  });
}

test('contract version is stable and changes with the criteria', () => {
  const a = buildContract('Acceptance criteria:\n- one thing\n- two things');
  const b = buildContract('Acceptance criteria:\n- one thing\n- two things');
  const c = buildContract('Acceptance criteria:\n- one thing\n- three things');
  assert.equal(a.version, b.version);
  assert.notEqual(a.version, c.version);
  assert.deepEqual(a.criteria.map((x) => x.id), ['C1', 'C2', 'T1']);
  assert.equal(a.issueCriteriaCount, 2);
});
