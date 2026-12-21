# TITAN state after T1

## What TITAN is today

TITAN-Runner is a public repo with a GitHub Actions pulse, a Cloudflare Worker with D1, a static Next.js dashboard on GitHub Pages, and a strict pull request judge. The pulse runs every 15 minutes. The Worker ticks every minute. The repo is the state store.

The T1 feature map has 12 rows. It comes from `node scripts/feature-map.mjs --json`. Of the 12 rows, 10 work, 0 are broken, and 2 are untested.

## What works

- Pulse loop: a full dry-run pulse claims and completes a task end to end.
- Morning Operational Brief: the Worker builds the brief and the dashboard card shows it.
- Pages dashboard: the static export shows the home screen, the Systems Deck, the Ops panels, and the brief card.
- Issue to task path: authorized titan-task Issues become tasks. The Worker mirrors trusted Issues into D1 and dispatches them.
- Judge workflow: the strict judge runs against a local stub provider in tests. It refuses a repo that is not public or not owned. It posts one comment and never edits code.
- Deploy path: the Worker deploy and the Pages deploy workflows pass the workflow checks. The latest Pages run succeeded on 2026-12-20. The Worker at /version reports commit f53471cf, built 2026-12-11.
- Notification path: events go through notify rules to Telegram, Discord, Slack, ntfy, and outbound webhooks. Host alerts open and close GitHub Issues.
- Safety and privacy wall: every acting path starts off. One allow list holds repos, labels, senders and targets. The owner and label check guards issue intake and the Worker mirror. The log privacy check runs in `scripts/check-all.mjs`. The deny list covers protected paths and branches.
- Safety rules and Reviewer Gate: the policy engine and the Reviewer Gate decide every action and gate every GitHub write.
- Provider canary: the nightly canary checks each provider and writes the public health mirror.

## What does not work or is not proved

- Broken rows: 0.
- Radar scan: untested. No radar feature exists in the repo. The nearest scanner is the issue text secret scan (`scripts/scan-issues.mjs`).
- System memory (lessons): untested. No test calls `POST /internal/system-memory` or `runMetaAgent`. Only the read path for `titan_lessons` is tested.
- Judge workflow: tests pass with a local stub provider. No live provider run has happened yet because no provider key is set.

## Open decisions

1. System memory (the memory system): the owner decides the direction. The write path is untested and the automatic 6-hour meta-agent loop is in place. Options are keep it, change it, or remove it. This decision is parked for the owner.
2. Radar scan: decide if a radar scan is a real next feature or a rename of the existing issue secret scan.
3. Pull request 5: the owner decides to rebase and merge directly, close as superseded, or split it. The PR touches protected workflow and reviewer paths, so the denylist gate is red by design.
4. Judge live check: the owner adds one provider key as an Actions secret (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, or `HF_API_KEY`) and runs the Judge workflow once.

## Next milestone plan

- T1: Build the safety and privacy wall. This milestone is complete.
- T2: Build the context graph. Move the untested rows to works or remove them. Decide the radar scan and add a test for the system memory write path.
- T3: Prove the live paths. Run the judge with one provider key and prove the brief and notification send path with one connected channel.
- T4: Re-run the feature map and close the open decisions. Keep the deploy path and the dashboard under the same checks.
