# TITAN state after T4

## What TITAN is today

TITAN-Runner is a public repo with a GitHub Actions pulse, a Cloudflare Worker with D1, a static Next.js dashboard on GitHub Pages, and a strict pull request judge. The pulse runs every 15 minutes. The Worker ticks every minute. The repo is the state store.

The T4 feature map has 14 rows. It comes from `node scripts/feature-map.mjs --json`. Of the 14 rows, 13 work, 0 are broken, and 1 is untested.

## What works

- Pulse loop: a full dry-run pulse claims and completes a task end to end.
- Morning Operational Brief: the Worker builds the brief and the dashboard card shows it.
- Pages dashboard: the static export shows the home screen, the Systems Deck, the Ops panels, the brief card, the Context panel and the Today panel.
- Issue to task path: authorized titan-task Issues become tasks. The Worker mirrors trusted Issues into D1 and dispatches them.
- Judge workflow: the strict judge runs against a local stub provider in tests. It refuses a repo that is not public or not owned. It posts one comment and never edits code.
- Deploy path: the Worker deploy and the Pages deploy workflows pass the workflow checks. The latest Pages run succeeded on 2026-12-20. The Worker at /version reports commit f53471cf, built 2026-12-11.
- Notification path: events go through notify rules to Telegram, Discord, Slack, ntfy, and outbound webhooks. Host alerts open and close GitHub Issues.
- Safety and privacy wall: every acting path starts off. One allow list holds repos, labels, senders and targets. The owner and label check guards issue intake and the Worker mirror. The log privacy check runs in `scripts/check-all.mjs`. The deny list covers protected paths and branches.
- Context graph: the builder writes a sorted graph to `data/context-graph.json` from local inputs and GitHub reads through the existing client. `scripts/context-graph.mjs --check` runs in `scripts/check-all.mjs`. Three read-only queries live in `scripts/context-query.mjs`. The Pages dashboard has a Context panel that reads the file at build time with no new fetch. The graph ignores generated files under `docs/briefs/`.
- Radar and briefs: `scripts/radar.mjs` has 10 pure signal functions and refuses repos off the allow list. The fixture score is 20 of 20 true positives with 0 false alarms and 0 false negatives. `scripts/brief.mjs` writes the top 5 items and 3 items that can wait with a repo, evidence and next command or link per item. `.github/workflows/brief.yml` runs at 6:30 AM Chicago in winter and commits brief files only on the scheduled run. The Pages dashboard has a Today panel that hides when the brief file is missing.
- Task intake from issues: `scripts/intake.mjs` reads one webhook payload or a REST issue array, checks the owner list in `config/intake-allow.json`, the repo allow list, the label `buffy:task`, the required body fields and private data, ignores PRs, drafts, closed issues and edits with no title change, and writes one stable queue to `data/task-queue.json`. `test/fixtures/intake/` has 12 scored cases, 6 accepted and 6 refused, plus 2 ignored cases. `node scripts/finish-check-intake.mjs` scores 12 of 12 with 0 private leaks. `scripts/brief.mjs` lists queued tasks near a deadline and a separate `Refused tasks` block under the 40 line cap. `scripts/intake-fetch.mjs` is read only and stops with one line when `TITAN_ENABLE_TASK_INTAKE` is off or `GITHUB_TOKEN` is missing. No live projects-hq read has happened yet because the sandbox has no token with access.
- Safety rules and Reviewer Gate: the policy engine and the Reviewer Gate decide every action and gate every GitHub write.
- Provider canary: the nightly canary checks each provider and writes the public health mirror.

## What does not work or is not proved

- Broken rows: 0.
- System memory (lessons): untested. No test calls `POST /internal/system-memory` or `runMetaAgent`. Only the read path for `titan_lessons` is tested.
- Judge workflow: tests pass with a local stub provider. No live provider run has happened yet because no provider key is set.
- Live radar reads: local files and fixtures are covered. Live issue, pull request and workflow run reads need `GITHUB_TOKEN` in the scheduled workflow and are not tested against the live API in the sandbox.
- Live task intake reads: the parser, fixtures, queue, switch and read path are covered by tests with a fake fetch. A live read from `shreyas-tech7/projects-hq` needs a token with read access to that private repo and the `TITAN_ENABLE_TASK_INTAKE` switch on. No live read has happened yet.

## Open decisions

1. System memory (the memory system): the owner decides the direction. The write path is untested and the automatic 6-hour meta-agent loop is in place. Options are keep it, change it, or remove it. This decision is parked for the owner.
2. Pull request 5: the owner decides to rebase and merge directly, close as superseded, or split it. The PR touches protected workflow and reviewer paths, so the denylist gate is red by design.
3. Judge live check: the owner adds one provider key as an Actions secret (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, or `HF_API_KEY`) and runs the Judge workflow once.

## Next milestone plan

- T1: Build the safety and privacy wall. This milestone is complete.
- T2: Build the context graph. This milestone is complete. The graph has 76 nodes and 172 edges on the local build. The T2 feature map had 13 rows: 11 works, 0 broken, 2 untested.
- T3: Build radar and briefs. This milestone is complete. The radar score is 20 of 20 with 0 false alarms. The context graph has 76 nodes and 172 edges on the local build. The T3 feature map has 13 rows: 12 works, 0 broken, 1 untested. The brief sample is `docs/briefs/2026-12-21.md`.
- T4: Task intake from issues. This milestone is complete. The parser, allow list, 12-case fixture score, stable queue, read path switch, brief join and rules doc are in place. The context graph has 85 nodes and 192 edges on the local build. The T4 feature map has 14 rows: 13 works, 0 broken, 1 untested. The brief sample is `docs/briefs/2026-12-21.md`.
- T5: Next milestone. Use the queued tasks from `data/task-queue.json` to plan and run one approved task through the existing pulse with the acting path still off by default. The owner decides the T5 scope and turns on `TITAN_ENABLE_TASK_INTAKE` only for a live read.
