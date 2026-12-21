# TITAN feature map

Command: `node scripts/feature-map.mjs --json`

The script scans the repo for each code file and symbol. It checks that the proof path exists. It prints a table by default and JSON with `--json`. It exits 0 only when every row has a status and an evidence path that exists.

Counts from the JSON output:

- Rows: 12
- Works: 10
- Broken: 0
- Untested: 2

A row whose proof cannot run goes to untested with the exact reason in the last column.

| Status | Feature | What it does | Code (file and function) | Proof | Reason |
| --- | --- | --- | --- | --- | --- |
| works | Pulse loop | Runs one pulse: opens state, reconciles, syncs issues, claims tasks, plans, runs steps, verifies, delivers, and writes state. | `src/engine/pulse.js` (`runPulse`), `src/pulse.js` (`runPulse`), `.github/workflows/titan-pulse.yml` | `test/pulse-integration.test.js` (test) | |
| works | Morning Operational Brief | Builds the daily brief from weather, calendar, task counts, key health, research, and pulse health. It runs at 07:30 America/Chicago when a channel is connected. The dashboard card can generate it and send it to channels. | `worker/src/schedules.js` (`generateDailyBrief`), `worker/src/routes.js` (`handleGetBrief`), `dashboard/components/BriefCard.tsx` (`BriefCard`) | `worker/test/assistant-schedules-mcp-oauth.test.mjs` (test) | |
| works | Pages dashboard | Static Next.js export on GitHub Pages. Shows the assistant home, the Systems Deck, the task queue, runs, provider health, the Ops panels, and the Morning Operational Brief card. | `dashboard/app/page.tsx` (`DashboardPage`), `dashboard/lib/opsView.ts` (`healthRows`), `dashboard/lib/workerApi.ts` (`fetchDailyBrief`) | `dashboard/test/core.test.ts` (test) | |
| works | Issue to task path | Reads open titan-task Issues from authorized authors, parses the titan-task-v1 YAML block, checks duplicates, and adds tasks. The Worker also mirrors trusted titan-task Issues into its own D1 queue and dispatches them to GitHub Actions. | `src/issueSync.js` (`syncIssuesIntoTasks`), `worker/src/tasks.js` (`mirrorGithubIssues`) | `test/issue-sync.test.js` (test) | |
| works | Judge workflow | Runs the strict pull request judge from a free model family that is not Freebuff. It reads a PR URL and a rubric, refuses a repo that is not public or not owned, posts one comment with each check, the score, the model and the family, and never edits code. Tests use a local stub provider. No live provider run yet. | `.github/workflows/judge.yml` (`Run the judge`), `scripts/pr_judge.py` (`main`) | `test/pr-judge.test.js` (test) | |
| works | Deploy path | Deploys the Worker to Cloudflare on worker/** pushes after D1 migrations and a vault key check, and deploys the dashboard static export to GitHub Pages after the public personal-data check. Latest Pages run succeeded on 2026-12-20. The Worker at /version reports commit f53471cf, built 2026-12-11. | `.github/workflows/worker-deploy.yml` (`wrangler deploy`), `.github/workflows/pages-deploy.yml` (`deploy-pages`) | `test/workflows.test.js` (test) | |
| works | Notification path | Records events in D1 and sends them through notify rules to Telegram, Discord, Slack, ntfy, and outbound webhook connections. It applies severity, quiet hours, and dedupe. It also opens and closes GitHub alert Issues for down hosts. | `worker/src/connectors/notifyRouter.js` (`routeEvents`), `worker/src/notify.js` (`emitEvent`) | `worker/test/telegram-router-mcp.test.mjs` (test) | |
| works | Safety and privacy wall | Keeps every acting path off by default, reads one allow list for repos, labels, senders and targets, checks the owner account and allowed label, scans log fixtures for personal data, and denies protected paths and branches. | `src/security/allowlist.js` (`guardTarget`), `src/security/switches.js` (`isSwitchOn`), `scripts/check-log-privacy.mjs` (`scanLogText`), `worker/src/lib/allow.js` (`isAllowedIssue`) | `test/safety-wall.test.js` (test) | |
| works | Safety rules and Reviewer Gate | Classifies every action, applies the safety rules and the autonomy level, and asks a model to judge actions that are not obviously safe. It gates every GitHub write. | `src/policy/engine.js` (`decide`), `src/reviewer/reviewer.js` (`reviewAction`) | `test/policy-engine.test.js` (test) | |
| works | Provider canary | Runs nightly and by hand. Sends one fixed task to each provider of the catalog, records healthy, degraded, down, or not_configured, and writes state/ops/health.json for the router and the Ops page. | `scripts/ops-canary.mjs` (`runCanary`), `.github/workflows/ops-canary.yml` (`ops-canary`) | `test/ops-canary.test.js` (test) | |
| untested | Radar scan | The milestone names a radar scan. No radar feature exists in this repo. The nearest scanner is scripts/scan-issues.mjs, which scans Issue and pull request text for secrets with gitleaks. It is not a radar. | `scripts/scan-issues.mjs` (`collectTexts`) | `test/scan-issues.test.js` (test) | No radar feature exists in the repo. Only the issue text secret scan (scan-issues.mjs) is present. |
| untested | System memory (lessons) | Stores lessons from failed or slow sub-agent tasks in D1 system_memory, writes an audit row, prepends lessons to new task briefs, and shows them in the dashboard. The 6-hour meta-agent queues the analysis tasks. | `worker/src/legacy.js` (`handleInternalSystemMemory`), `worker/src/meta-agent.js` (`runMetaAgent`), `scripts/run-subagent-task.mjs` (`maybeRecordSystemMemory`) | `worker/test/telegram-router-mcp.test.mjs` (test) | No test calls POST /internal/system-memory or runMetaAgent. Only the titan_lessons read is tested. |
