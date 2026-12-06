// Thin Jira REST helpers. Calls run as the app (asApp) because third-party MCP clients
// do not always carry a user consent entry. Every caller-facing operation checks the
// caller's own Jira permissions inline with checkIssuePermissions() before touching data.
import api, { route } from '@forge/api';

export class UserError extends Error {}

export async function getIssue(issueKey) {
  const key = String(issueKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(key)) throw new UserError(`"${issueKey}" is not a Jira issue key (expected something like KAN-12)`);
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${key}?fields=summary,status,description,assignee,reporter,project,issuetype`);
  if (res.status === 404) throw new UserError(`Issue ${key} was not found`);
  if (!res.ok) throw new Error(`Jira returned ${res.status} for ${key}`);
  const j = await res.json();
  return {
    id: j.id,
    key: j.key,
    summary: j.fields.summary,
    status: j.fields.status?.name,
    statusCategory: j.fields.status?.statusCategory?.key,
    description: j.fields.description,
    assignee: j.fields.assignee ? { accountId: j.fields.assignee.accountId, name: j.fields.assignee.displayName } : null,
    reporter: j.fields.reporter ? { accountId: j.fields.reporter.accountId, name: j.fields.reporter.displayName } : null,
    projectKey: j.fields.project?.key,
    projectId: j.fields.project?.id,
    issueType: j.fields.issuetype?.name,
  };
}

// Returns the subset of `permissions` the user holds on the issue.
export async function checkIssuePermissions(accountId, issue, permissions, preferUser = false) {
  if (!accountId) return new Set();
  if (!preferUser) return checkAsApp(accountId, issue, permissions);
  // In the issue panel, ask Jira as the viewing user.
  try {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=${permissions.join(',')}`);
    if (res.ok) {
      const j = await res.json();
      return new Set(permissions.filter((p) => j.permissions?.[p]?.havePermission));
    }
    console.warn(`asUser permission check returned ${res.status}`);
  } catch (e) {
    // asUser is not available in this invocation (no user consent yet); fall through to the app-side check.
    console.warn(`asUser unavailable: ${e.message}`);
  }
  return checkAsApp(accountId, issue, permissions);
}

// App-side check: "find users with permissions" filtered to the one caller, once per permission.
async function checkAsApp(accountId, issue, permissions) {
  const granted = new Set();
  for (const p of permissions) {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/user/permission/search?permissions=${p}&issueKey=${issue.key}&accountId=${accountId}&maxResults=1`);
    if (!res.ok) {
      throw new UserError(`DoneGate could not confirm your Jira permissions on ${issue.key} (status ${res.status}).`);
    }
    const users = await res.json();
    if (Array.isArray(users) && users.some((u) => u.accountId === accountId)) granted.add(p);
  }
  return granted;
}

export async function requirePermission(accountId, issue, permission, what, preferUser = false) {
  const granted = await checkIssuePermissions(accountId, issue, [permission], preferUser);
  if (!granted.has(permission)) throw new UserError(`You do not have permission to ${what} on ${issue.key}`);
}

export async function addComment(issueKey, adfBody) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ body: adfBody }),
  });
  if (!res.ok) throw new Error(`Could not add comment (${res.status})`);
  return res.json();
}

export async function searchIssues(jql, max = 25) {
  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ jql, maxResults: max, fields: ['summary', 'status', 'assignee'] }),
  });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const j = await res.json();
  return (j.issues || []).map((i) => ({ id: i.id, key: i.key, summary: i.fields.summary, status: i.fields.status?.name }));
}

export async function getUserName(accountId) {
  if (!accountId) return 'unknown';
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
    if (!res.ok) return accountId;
    return (await res.json()).displayName || accountId;
  } catch {
    return accountId;
  }
}
