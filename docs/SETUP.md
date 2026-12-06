# DoneGate setup and test guide

Allow about 10 minutes. The Rovo path (part B) works without any MCP client. The external agent path (part C) needs one admin toggle and one OAuth consent.

## A. Install and turn on the gate (site admin)

1. Open the install link: `INSTALL_LINK` → choose your site → **Jira** → Install.
2. Create a test issue in a **company-managed** project. Put this in the description:

   ```
   Acceptance criteria
   - A declined card shows an inline error under the card field within 2 seconds
   - The error text comes from the processor decline code, mapped to plain language
   - Retrying after a decline reuses the same idempotency key
   ```

   (A heading or bold "Acceptance criteria" line followed by bullets, a checklist, or Given/When/Then lines all work.)
3. Open the issue. In the toolbar under the title, click the **Apps** icon → **DoneGate**. The panel shows C1–C3 plus team rule T1, all "No evidence", gate **Blocked**.
4. Add the validator: **Project settings → Workflows → Edit** → click the transition into **Done** → **Rules: Validate details (+)** → **DoneGate evidence gate** → **Add** → **Update workflow**. No configuration is needed.
5. Try to move the issue to Done. Jira refuses with: `DoneGate: KEY-1: BLOCKED (0/4 criteria satisfied). C1 has no evidence; …`

Optional: **Jira settings → Apps → DoneGate team rules** to edit the team-wide rules (one per line).

## B. Ask Rovo (no extra setup)

1. On the issue, open **Ask Rovo** → agent picker → search **DoneGate Reviewer**.
2. Try: "What is still unproven on this issue?", "Summarise the evidence for this issue", "Which open issues need a reviewer?"

The agent only answers from DoneGate data (contract, evidence, audit trail). Verify, reject and override are deliberately not available to it.

## C. Connect a coding agent over MCP

1. **Turn on external tools (site or org admin):** admin.atlassian.com → **Apps → Sites →** your site **→ Connected apps → DoneGate → Tools: "Expose tools to MCP-compatible apps" → Enable tools**.
2. **Add the server to Claude Code:**

   ```bash
   claude mcp add --transport http donegate https://mcp.atlassian.com/forge/APP_ID
   ```

   Run `/mcp`, choose donegate, sign in. The consent page asks you to pick the site and approve: click **Accept**.
   Any MCP client with OAuth 2.1 support works the same way (Cursor, VS Code, MCP Inspector).
3. **Add the skill (optional, recommended):** copy `skills/donegate/SKILL.md` to `.claude/skills/donegate/SKILL.md` in your repo.
4. Try it:
   - "Mark KEY-1 as done." → the agent calls `request_gate`, gets BLOCKED, and says so instead of claiming done.
   - "Implement KEY-1 and get it through the DoneGate gate." → the agent reads the contract, works, runs tests, submits evidence per criterion, calls `request_gate`.
   - Watch the panel update while it works (it refreshes every few seconds).
5. In the panel, **Reject** one criterion with a reason. Ask the agent to get the issue through the gate again: it reads your reason from `get_work_contract` and fixes that specific gap.
6. Move the issue to Done: now Jira allows it.

## Troubleshooting

- **"not allowed to expose its tools over the external MCP endpoint"**: the Tools toggle in step C1 is off for this site. If the app is installed on Confluence too, toggle it off and on again.
- **Tool names end in `_development`/`_staging`**: you are on a non-production install. The tools work the same.
- **"could not confirm your Jira permissions"**: the calling user cannot see or edit that issue. DoneGate checks the human behind the agent on every call.
- **The validator is not listed**: it needs a company-managed project workflow.
