// Seed demo issues on a Jira site for DoneGate.
// Usage: JIRA_SITE=https://your-site.atlassian.net JIRA_EMAIL=... JIRA_TOKEN=... node seed.mjs [PROJECTKEY]
const site = process.env.JIRA_SITE;
const auth = 'Basic ' + Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_TOKEN}`).toString('base64');
const project = process.argv[2] || 'PAY';

const p = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const h = (text) => ({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text }] });
const ul = (...items) => ({ type: 'bulletList', content: items.map((t) => ({ type: 'listItem', content: [p(t)] })) });
const tasks = (...items) => ({
  type: 'taskList',
  attrs: { localId: 'tl1' },
  content: items.map((t, i) => ({ type: 'taskItem', attrs: { localId: `ti${i}`, state: 'TODO' }, content: [{ type: 'text', text: t }] })),
});
const doc = (...content) => ({ type: 'doc', version: 1, content });

const issues = [
  {
    summary: 'Show a clear error when a card is declined at checkout',
    description: doc(
      p('Today a declined card leaves the checkout spinner running forever and customers retry, creating duplicate authorisations.'),
      h('Acceptance criteria'),
      ul(
        'A declined card shows an inline error under the card field within 2 seconds',
        'The error text comes from the processor decline code, mapped to plain language',
        'Retrying after a decline reuses the same idempotency key, so no duplicate authorisation is created'
      ),
      h('Notes'),
      p('Processor sandbox card 4000 0000 0000 0002 always declines.')
    ),
  },
  {
    summary: 'Retry failed payment webhooks with backoff',
    description: doc(
      p('Webhook deliveries to merchants fail silently when their endpoint is down.'),
      tasks(
        'Failed deliveries are retried 5 times with exponential backoff',
        'After the last retry the event lands in the dead-letter queue',
        'Merchants can replay dead-lettered events from the dashboard'
      )
    ),
  },
  {
    summary: 'Investigate why the refunds report is slow',
    description: doc(p('The monthly refunds report takes over a minute for large merchants. Find out why.')),
  },
];

async function call(path, body) {
  const res = await fetch(site + path, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

const me = await (await fetch(site + '/rest/api/3/myself', { headers: { Authorization: auth } })).json();
for (const i of issues) {
  const r = await call('/rest/api/3/issue', {
    fields: { project: { key: project }, issuetype: { name: 'Task' }, summary: i.summary, description: i.description, assignee: { accountId: me.accountId } },
  });
  console.log(r.key, i.summary);
}
