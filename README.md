# DoneGate

Coding agents now pick up Jira issues and close them. Most of the time they say "done" with nothing to back it, and a reviewer later finds that half the acceptance criteria were never checked.

DoneGate is a Forge app that makes "done" mean something:

1. It reads the acceptance criteria from the issue description and freezes them into a numbered **work contract** (C1, C2, … plus team rules T1, T2, …).
2. A coding agent (Claude Code, Cursor, anything that speaks MCP) reads that contract over **MCP** and submits **evidence** per criterion: test output, command output, a diff, a CI run.
3. The **issue panel** shows every criterion with its proof, the commit it ran against, and who submitted it. A reviewer can **verify** or **reject with a reason**. The agent sees the reason the next time it reads the contract.
4. A **workflow validator** blocks the transition to Done until every criterion is proven (or a project admin overrides it, with a logged reason).
5. A **Rovo agent** ("DoneGate Reviewer") answers "what's still unproven on this issue?" from the same data, inside Jira.

No model runs inside the app. The gate is deterministic: same contract + same evidence = same verdict. All data stays in Forge SQL on Atlassian's infrastructure (Runs on Atlassian eligible).

## How the gate decides

Each criterion is in one state, taken from its latest evidence for the current contract version:

| State | Meaning | Blocks Done? |
|---|---|---|
| No evidence | nothing submitted | yes |
| Claimed | `note` or `link` only | yes, until a reviewer verifies |
| Proven | `test` / `command` / `diff` / `ci` with real output | no |
| Verified | a reviewer clicked Verify | no |
| Failing | output shows failures or non-zero exit code | yes |
| Rejected | a reviewer rejected it, with a reason | yes, until new evidence |

Gate: **GREEN** when every criterion is Proven or Verified, **AMBER** when the only gaps are claims waiting for review, **RED** otherwise. Issues with no acceptance criteria are RED: DoneGate will not pretend there is a definition of done.

If someone edits the acceptance criteria, the contract version changes and older evidence goes stale automatically. Overrides are tied to one contract version too.

## MCP tools

Endpoint: `https://mcp.atlassian.com/forge/545bab53-9aea-41d2-b3b2-0d67d3662383` (OAuth 2.1, you pick the site and approve).

| Tool | What it does |
|---|---|
| `get_work_contract(issueKey)` | criteria, state per criterion, reviewer rejection reasons, next step |
| `submit_evidence(issueKey, criterionId, kind, summary, output?, exitCode?, commitSha?)` | record proof for one criterion |
| `request_gate(issueKey)` | PASSED, or BLOCKED with the exact open criteria |
| `ask_reviewer(issueKey, question)` | comment on the issue and mention the reporter |
| `list_my_contracts()` | your open issues with gate status |

Agents cannot verify their own evidence: verify, reject and override exist only in the Jira panel, for people.

## Agent skill (Claude Code, Cursor, …)

[`skills/donegate/SKILL.md`](skills/donegate/SKILL.md) tells an agent to read the contract first, prove each criterion, and call `request_gate` before it ever says "done". The same file is shipped inside the app as a `rovo:skill`.

Claude Code:

```bash
claude mcp add --transport http donegate https://mcp.atlassian.com/forge/545bab53-9aea-41d2-b3b2-0d67d3662383
mkdir -p .claude/skills/donegate
curl -o .claude/skills/donegate/SKILL.md https://raw.githubusercontent.com/JeongHanJun/donegate/main/skills/donegate/SKILL.md
```

Then run `/mcp` once to sign in.

## Setup

See [docs/SETUP.md](docs/SETUP.md) for the admin steps (install, add the validator to a workflow, turn on external MCP tools) and a 5-minute test script.

## Build from source

```bash
npm install
npm test            # parser + gate unit tests (node --test)
forge register      # if you deploy your own copy
forge deploy && forge install
```

Code map:

- `src/lib/criteria.js`: acceptance criteria extraction (section headings, checklists, Given/When/Then), contract versioning
- `src/lib/gate.js`: evidence classification and the verdict
- `src/lib/db.js`: Forge SQL schema (contracts, evidence, audit) and queries
- `src/lib/service.js`: shared operations used by MCP tools, Rovo, panel and validator
- `src/tools.js`: action handlers (MCP + Rovo)
- `src/frontend/panel.jsx`: issue panel (UI Kit)
- `src/index.js`: workflow validator and entry points

## License

MIT
