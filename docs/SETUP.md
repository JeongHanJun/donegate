# DoneGate setup and test guide

Allow about 10 minutes. The Rovo path (part B) works without any MCP client. The external agent path (part C) needs one admin toggle and one OAuth consent.

## A. Install and turn on the gate (site admin)

1. Open the install link: [install DoneGate](https://developer.atlassian.com/console/install/545bab53-9aea-41d2-b3b2-0d67d3662383?signature=AYABeHbsfP2vI7kcgs03GujTkOUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB1Du9xx56OiM6K4PPna539wAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGujl50I%2B3Qm76nyZQIBEIA7JaSeF3x%2BrCsuS4%2FzxUaF2YHHZZSdJR6c7f4gh1%2F8aNJcydQ7z5wd9QLS5MpuHEzFPVG7UZa1GqUAfAcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH6gqmXcHlZ5880MBhwBYG1AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM5evKvkhlvZfFhw9fAgEQgDu0Irnw3PL867rPTiXjvUdm6I%2B6M3IZXipRnW7doAFGZaU0x%2BNiM1%2B5lrDuT70C0Ebc4wfeMpD3dtiedQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAeiHDSIviUkyodFBYdaSMiIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyp1T1qXtQDE3mu1QoCARCAO%2F5rzugJraxxbN7yJ7YMtfHhE4U1I80DmG8Hiq4Fwco7wPXKU1wCUILpxdiqLeLXTsPLIk8Aq1XHKmJXAgAAAAAMAAAQAAAAAAAAAAAAAAAAAC67J4lI3cLXhQbDwUPhdzL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJVmRaFXbe6SGUajtDQ6gkSKhE%2BsWWvaNMKZUD%2Bjx5JM%2FT7t1tXCYrvwVMZBufnySIwQDp0Pf3O9Wyqnz5%2FP42nvvU%3D&product=jira) → choose your site → **Jira** → Install.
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
   claude mcp add --transport http donegate https://mcp.atlassian.com/forge/545bab53-9aea-41d2-b3b2-0d67d3662383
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
