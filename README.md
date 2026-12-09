# DoneGate

**Coding agents can't call a Jira issue done until every acceptance criterion has proof.**

![DoneGate](docs/img/cover.jpg)

[Demo video (3:45)](https://youtu.be/M_6ehdumyUk) · [Install on your Jira site](docs/SETUP.md#a-install-and-turn-on-the-gate-site-admin) · [10-minute test guide](docs/SETUP.md) · [SKILL.md for your agent](skills/donegate/SKILL.md)

## The problem, in one number

66% of developers say their biggest frustration with AI tools is code that is "almost right, but not quite" ([Stack Overflow Developer Survey 2025](https://survey.stackoverflow.co/2025/ai), 84% of respondents use or plan to use AI tools). Coding agents now pick up Jira issues and report "done". Jira has no way to tell which "done" is real, so a reviewer re-tests everything by hand.

## What DoneGate does

| Who | Where | What they get |
|---|---|---|
| Coding agent (Claude Code, Cursor, any MCP client) | 6 tools on Atlassian's MCP endpoint (`rovo:mcp`) | A numbered contract (C1, C2, T1 ...) from the issue's acceptance criteria. It submits real test output per criterion and asks the gate for a verdict. |
| Reviewer | Issue panel | Every criterion with its proof, the commit, and whether it came via MCP, Rovo or a person. **Verify**, or **Reject with a reason** that the agent reads on its next call. |
| Team | Workflow validator | The move to Done fails with the exact list of what is missing. Admins can override, with a logged reason. |
| Anyone in Jira | Rovo agent "DoneGate Reviewer" | "What is still unproven on this issue?" answered from the same data. |

![Claude Code submits evidence over MCP while the Jira panel fills in](docs/img/agent_and_panel.jpg)

No model runs inside the app. The gate is deterministic: same contract + same evidence = same verdict. All data stays in Forge SQL on Atlassian's infrastructure (Runs on Atlassian eligible).

## Try it in 2 minutes (after install)

1. Put an "Acceptance criteria" heading with 2 or 3 bullets in any issue description of a company-managed project.
2. Open the issue → Apps → **DoneGate**. You see C1, C2, ... and team rule T1, gate **Blocked**.
3. Ask Rovo → agent **DoneGate Reviewer** → "What is still unproven on this issue?"
4. For the MCP path, turn on the admin toggle and connect Claude Code (two commands below), then say "Mark KEY-1 as done". The agent reads the contract and refuses.

Full steps, including the workflow validator: [docs/SETUP.md](docs/SETUP.md).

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
| `list_my_contracts(includeUnassigned?)` | open issues with gate status, the ones waiting for a reviewer first |
| `get_evidence_trail(issueKey)` | every submission, review decision and gate check for one issue |

Agents cannot verify their own evidence: verify, reject and override exist only in the Jira panel, for people. Every call checks the Jira permissions of the human behind the agent.

A real `submit_evidence` answer (from our demo site):

```json
{"ok":true,"evidenceId":30001,"criterion":"C3","criterionState":"attested",
 "note":"Recorded as a claim only. Attach real test or command output, or a reviewer must verify it.",
 "gate":"RED","satisfied":"0/4"}
```

The panel then shows that row as "note · claim only · via MCP agent", so the reviewer knows it came from an external agent and is not proof yet.

## Agent skill and MCP clients

[`skills/donegate/SKILL.md`](skills/donegate/SKILL.md) tells an agent to read the contract first, prove each criterion, and call `request_gate` before it ever says "done". The same file is shipped inside the app as a `rovo:skill`.

Claude Code:

```bash
claude mcp add --transport http donegate https://mcp.atlassian.com/forge/545bab53-9aea-41d2-b3b2-0d67d3662383
mkdir -p .claude/skills/donegate
curl -o .claude/skills/donegate/SKILL.md https://raw.githubusercontent.com/JeongHanJun/donegate/main/skills/donegate/SKILL.md
```

Then run `/mcp` once to sign in.

Other clients (config shown for reference; Claude Code and the official MCP TypeScript SDK client are the ones we tested):

```jsonc
// Cursor: .cursor/mcp.json
{ "mcpServers": { "donegate": { "url": "https://mcp.atlassian.com/forge/545bab53-9aea-41d2-b3b2-0d67d3662383" } } }

// VS Code: .vscode/mcp.json
{ "servers": { "donegate": { "type": "http", "url": "https://mcp.atlassian.com/forge/545bab53-9aea-41d2-b3b2-0d67d3662383" } } }
```

No coding agent at hand? `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, paste the URL, connect, and call `get_work_contract` by hand.

## Setup

See [docs/SETUP.md](docs/SETUP.md) for the admin steps (install, add the validator to a workflow, turn on external MCP tools) and a 5-minute test script.

## Build from source

```bash
npm install
npm test            # 26 parser + gate unit tests (node --test)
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
