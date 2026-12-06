---
name: donegate
description: Use when working on a Jira issue whose project uses DoneGate, and always before saying a Jira issue is done, finished or ready to close. Reads the issue's acceptance criteria as a numbered contract, records proof for each criterion, and asks the gate for a verdict.
---

# DoneGate: prove it before you call it done

DoneGate turns a Jira issue's acceptance criteria into a numbered **work contract** (C1, C2, … from the issue, T1, T2, … from team rules).
Jira will not let the issue move to Done until every item has proof, or a reviewer has verified it.

The tools come from the DoneGate MCP server (`https://mcp.atlassian.com/forge/<appId>`). In some environments their names carry a suffix such as `_development`.

| Tool | Use it to |
|---|---|
| `get_work_contract(issueKey)` | Read the criteria, their current state and any reviewer rejection reasons |
| `submit_evidence(issueKey, criterionId, kind, summary, output?, exitCode?, commitSha?)` | Record proof for one criterion |
| `request_gate(issueKey)` | Get the verdict: PASSED or BLOCKED with the exact criteria still open |
| `ask_reviewer(issueKey, question)` | Post a question on the issue for the reviewer, when a criterion is unclear |
| `list_my_contracts()` | See your open issues and their gate status |
| `get_evidence_trail(issueKey)` | (Inside Rovo only) Full history of submissions, reviewer decisions and gate checks for one issue |

## Workflow

1. **Start of work:** call `get_work_contract` for the issue. Treat the criteria as the definition of done. Do not add, drop or reword criteria yourself.
2. **While working:** for each criterion, write or run a check that actually exercises it (a test, a command, a script).
3. **After each check:** call `submit_evidence` with:
   - `kind`: `test` or `command` when you ran something, `diff` for a code diff, `ci` for a CI run, `link` or `note` only when nothing can be run.
   - `summary`: one sentence saying what you checked and how.
   - `output`: the real, unedited tail of the output. Never paste output you did not get.
   - `exitCode`: the process exit code when you have it.
   - `commitSha`: the commit the check ran against.
4. **Before saying "done":** call `request_gate`.
   - **PASSED**: tell the user it is done and that the gate passed.
   - **BLOCKED**: do not say it is done. Fix what the verdict lists and submit new evidence, then call `request_gate` again.
5. **If a criterion was rejected:** `get_work_contract` shows the reviewer's reason under `rejectionReason`. Address that reason specifically, then submit new evidence.
6. **If a criterion is ambiguous or impossible:** call `ask_reviewer` and tell the user you are waiting. Do not mark it as met.

## Rules

- `note` and `link` evidence only count as claims. A human reviewer must verify them before the gate passes.
- Output showing failures (non-zero exit code, "N failed", `FAIL`) blocks the criterion even if you think it is fine.
- If the issue's acceptance criteria change, earlier evidence becomes stale. Read the contract again.
- Never try to move the issue to Done while `request_gate` says BLOCKED. The Jira workflow will reject the transition anyway.
