# TITAN state after T3

## What TITAN is today

TITAN-Runner is a public repo with a GitHub Actions pulse, a Cloudflare Worker with D1, a static Next.js dashboard on GitHub Pages, and a strict pull request judge. The pulse runs every 15 minutes. The Worker ticks every minute. The repo is the state store.

The T3 feature map has 13 rows. It comes from `node scripts/feature-map.mjs --json`. Of the 13 rows, 12 work, 0 are broken, and 1 is untested.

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
- Safety rules and Reviewer Gate: the policy engine and the Reviewer Gate decide every action and gate every GitHub write.
- Provider canary: the nightly canary checks each provider and writes the public health mirror.

## What does not work or is not proved

- Broken rows: 0.
- System memory (lessons): untested. No test calls `POST /internal/system-memory` or `runMetaAgent`. Only the read path for `titan_lessons` is tested.
- Judge workflow: tests pass with a local stub provider. No live provider run has happened yet because no provider key is set.
- Live radar reads: local files and fixtures are covered. Live issue, pull request and workflow run reads need `GITHUB_TOKEN` in the scheduled workflow and are not tested against the live API in the sandbox.

## Open decisions

1. System memory (the memory system): the owner decides the direction. The write path is untested and the automatic 6-hour meta-agent loop is in place. Options are keep it, change it, or remove it. This decision is parked for the owner.
2. Pull request 5: the owner decides to rebase and merge directly, close as superseded, or split it. The PR touches protected workflow and reviewer paths, so the denylist gate is red by design.
3. Judge live check: the owner adds one provider key as an Actions secret (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, or `HF_API_KEY`) and runs the Judge workflow once.

## Next milestone plan

- T1: Build the safety and privacy wall. This milestone is complete.
- T2: Build the context graph. This milestone is complete. The graph has 76 nodes and 172 edges on the local build. The T2 feature map had 13 rows: 11 works, 0 broken, 2 untested.
- T3: Build radar and briefs. This milestone is complete. The radar score is 20 of 20 with 0 false alarms. The context graph has 76 nodes and 172 edges on the local build. The T3 feature map has 13 rows: 12 works, 0 broken, 1 untested. The brief sample is `docs/briefs/2026-12-21.md`.
- T4: Hand off to Vogue through issues labeled `buffy:task` in `shreyas-tech7/projects-hq`. The owner author is the only allowed author. Re-run the feature map and keep the deploy path and dashboard under the same checks.
