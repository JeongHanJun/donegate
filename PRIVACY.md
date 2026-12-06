# DoneGate privacy policy

Last updated: 2026-12-06. Vendor: RyanLab (라이언랩). Contact: hanjunjung@gmail.com

## What DoneGate stores

DoneGate is a Forge app. It runs entirely on Atlassian's infrastructure and sends no data anywhere else. There is no external server, no analytics service and no third-party AI model.

It stores the following in the app's Forge SQL database, inside your Atlassian site's Forge storage:

- **Work contracts:** for each issue DoneGate has seen, the issue key and ID, the acceptance criteria text taken from the issue description, and the contract version.
- **Evidence:** what your coding agent or your team submits per criterion (kind, summary, command or test output up to 4,000 characters, exit code, commit SHA), the Atlassian account ID of the submitter, and the reviewer's decision and reason.
- **Audit trail:** time, Atlassian account ID, and a short description of each action (contract created or changed, evidence submitted, verified or rejected, override, workflow check).
- **Team rules:** the text an admin enters on the DoneGate admin page.

## What DoneGate reads

Through Jira's REST API it reads: issue summary, status, description, assignee, reporter and project. It also checks the calling user's Jira permissions on an issue and looks up user display names. The `ask_reviewer` tool posts a comment on the issue.

## Who can see the data

People who can open the issue in Jira see the DoneGate panel for that issue. MCP clients and the Rovo agent can read a contract only for users who can browse that issue. The vendor has no access to your data. Forge logs may contain error messages, and Atlassian's log sharing settings for the app apply to them.

## Retention and deletion

Data stays in Forge storage while the app is installed. When the app is uninstalled, Atlassian deletes the app's stored data according to the Forge data retention rules. To ask for deletion earlier, email hanjunjung@gmail.com with your site URL.

## Changes

Changes to this policy are published in this file in the public repository.
