# GOAL.md

## T3: Radar and briefs

Goal number: T3

Goal: Find what needs attention each morning and write a short brief. The radar finds at least 18 of 20 planted problems with at most 2 false alarms. The brief is ready before 7:30 AM Chicago.

Numbers to reach:
- 10 signal kinds in `scripts/radar.mjs`, each a small pure function.
- 20 planted problems in `test/fixtures/radar/` across at least 6 kinds, with an answer key `expected.json`.
- 1 score command `node scripts/check-radar.mjs` and `node scripts/finish-check-radar.mjs` that exits 0 only when TP is 18 or more out of 20 and FP is 2 or less.
- 1 brief builder `scripts/brief.mjs` with top 5 items, 3 items that can wait, a repo for each item and a next command or link. The markdown brief is at most 40 lines.
- 1 schedule `.github/workflows/brief.yml` with cron `30 12 * * *` (6:30 AM Chicago in winter) and `workflow_dispatch`. It commits only on the scheduled run and exits 0 with no commit when nothing changed.
- 1 Today panel on the Pages dashboard that reads `data/brief.json` and hides when the file is missing.
- 1 timing test that fails when a fixture scan takes more than 20 seconds.
- 1 feature row for the radar and brief from `node scripts/feature-map.mjs --json`.

FINISH WHEN: `node scripts/finish-check-radar.mjs && node scripts/brief.mjs --build && node scripts/check-all.mjs` exits 0 and `npm test` exits 0 with 0 fail and a pass count above the 722 baseline.

## Checks

- `node scripts/finish-check-radar.mjs` prints the TP, FP and FN table and exits 0 only when TP is 18 or more and FP is 2 or less.
- The fixture scan finishes in less than 20 seconds.
- `node scripts/brief.mjs --build` writes `data/brief.json` and `docs/briefs/<YYYY-MM-DD>.md`. The markdown file is at most 40 lines and every item has evidence.
- The brief workflow has cron hour 12 and minute 30, uses the repo action pins, and commits only on schedule.
- The Today panel reads `data/brief.json` and shows nothing when the file is missing.
- Radar reads only repos on the allow list. A repo off the list is refused with one log line.
- `data/brief.json` holds the real scan seconds for the owner repos.
- `node scripts/check-all.mjs` exits 0 with real counts against the 722 root and 318 worker baselines.
- `node scripts/feature-map.mjs --json` exits 0 and every number in `docs/FEATURE-MAP.md` and `docs/TITAN-STATE.md` comes from that output.
- Security gate on changed files: gitleaks, osv-scanner and semgrep with 0 new Critical or High findings. No secret in a file.
- Hostile judge scores every rubric check yes with the prompt "Assume flaws exist. Grade each check yes or no with one line of evidence. No partial credit."

## Stop rules

- The same error 3 times: write the item in FOOTGUNS.md and HANDOVER.md, stop the milestone, and report.
- A usage limit stops the work: write HANDOVER.md with the exact next step and push.
- A judge "no" after 2 re-judge rounds: write the open item in FOOTGUNS.md and HANDOVER.md, leave the PR open, and report.
- Never weaken a check or lower the 18 of 20 bar. Never merge with a red or missing check. Never force push. Never change repo settings, visibility, Pages, Actions, or branch protection. Never delete an issue, a release, or a branch not created in this run. Never spend money.

## T2: Context graph

Goal number: T2

Goal: Build a deterministic context graph of TITAN work from free sources. A briefing or a question can find the right repo, issue, decision and doc. The graph holds no personal data except the owner handle.

Numbers to reach:
- 7 node types: repo, issue, pr, doc, decision, goal and project.
- 6 edge types: mentions, depends_on, blocks, decided_by, belongs_to and supersedes.
- 1 graph file: `data/context-graph.json` with nodes, edges, `built_at`, sources and `sha256` of the sorted node ids.
- 1 builder `scripts/context-graph.mjs` with `--build`, `--json`, `--check` and `--out`.
- 1 freshness step in `scripts/check-all.mjs` that fails on an old file or a hash mismatch.
- 3 read-only queries in `scripts/context-query.mjs`: `--about`, `--neighbors` and `--stale`.
- 1 Context panel on the Pages dashboard that reads the graph file at build time with no new fetch.
- 1 feature row for the context graph from `node scripts/feature-map.mjs --json`.

FINISH WHEN: `node scripts/context-graph.mjs --check && node scripts/check-all.mjs` exits 0 and `npm test` exits 0 with 0 fail and a pass count above the 716 baseline.

## Checks

- `node scripts/context-graph.mjs --build` writes `data/context-graph.json` and prints a one-line summary.
- `node scripts/context-graph.mjs --check` exits 0 on a fresh file and exits 1 on an old file or a hash mismatch.
- Two builds on the same inputs give the same node ids and the same sha256. A timestamp never enters the hash.
- `node scripts/context-query.mjs --about`, `--neighbors` and `--stale` each pass on the fixture graph.
- The Context panel reads `data/context-graph.json` and shows nothing when the file is missing.
- A repo off the allow list is refused. The graph holds no email address, phone number, client name or secret.
- `node scripts/check-all.mjs` exits 0. `npm test` exits 0 with real counts against the 716 baseline. Worker tests stay at 318 pass.
- `node scripts/feature-map.mjs --json` exits 0 and every number in `docs/FEATURE-MAP.md` and `docs/TITAN-STATE.md` comes from that output.
- Security gate on changed files: gitleaks, osv-scanner and semgrep with 0 new Critical or High findings. No secret in a file.
- Hostile judge scores every rubric check yes with the prompt "Assume flaws exist. Grade each check yes or no with one line of evidence. No partial credit."

## Stop rules

- The same error 3 times: write the item in FOOTGUNS.md and HANDOVER.md, stop the milestone, and report.
- A usage limit stops the work: write HANDOVER.md with the exact next step and push.
- A judge "no" after 2 re-judge rounds: write the open item in FOOTGUNS.md and HANDOVER.md, leave the PR open, and report.
- Never weaken a check to get a pass. Never merge with a red or missing check. Never force push. Never change repo settings, visibility, Pages, Actions, or branch protection. Never delete an issue, a release, or a branch not created in this run. Never spend money.

## T1: Safety and privacy wall

Goal number: T1

Goal: Make the safety and privacy limits real code and tests. Every path that can act starts off. One allow list holds the repos, labels, senders and targets that TITAN may touch. No personal data or secret reaches a log, a workflow output or the dashboard.

Numbers to reach:
- 1 allow list file: `config/allow.json` with a reader in `src/security/allowlist.js`.
- 6 acting paths default to off: pulse writes, worker dispatch, judge comment, deploy, notifications and issue mirror. Each path has one test.
- 1 privacy check step in `scripts/check-all.mjs` that fails on a token, an email address or a phone number in a log fixture.
- 1 secret test that reads the changed files and fails on a key-shaped string.
- 4 new deny list paths with one test for each path.
- 12 feature rows in `docs/FEATURE-MAP.md` from `node scripts/feature-map.mjs --json`, with 10 works, 0 broken and 2 untested.

FINISH WHEN: `node scripts/check-all.mjs` exits 0 and `npm test` exits 0 with 0 fail and a pass count above the 696 baseline.

## Checks

- `node scripts/check-all.mjs` exits 0.
- `node scripts/check-all.mjs --fast` exits 0 with the new log privacy step.
- `npm test` exits 0 and the report gives the real pass and fail counts against the 696 baseline.
- `node scripts/feature-map.mjs --json` exits 0 and every number in `docs/FEATURE-MAP.md` and `docs/TITAN-STATE.md` comes from that output.
- Security gate on changed files: gitleaks, osv-scanner and semgrep with 0 new Critical or High findings. No secret in a file.
- Hostile judge scores every rubric check yes with the prompt "Assume flaws exist. Grade each check yes or no with one line of evidence. No partial credit."

## Stop rules

- The same error 3 times: write the item in FOOTGUNS.md and HANDOVER.md, stop the milestone, and report.
- A usage limit stops the work: write HANDOVER.md with the exact next step and push.
- A judge "no" after 2 re-judge rounds: write the open item in FOOTGUNS.md and HANDOVER.md, leave the PR open, and report.
- Never weaken a check to get a pass. Never merge with a red or missing check. Never force push. Never change repo settings, visibility, Pages, Actions, or branch protection. Never delete an issue, a release, or a branch not created in this run. Never spend money.

## T0: Feature map and open PRs

Goal number: T0

Goal: Make one machine-checkable map of what TITAN-Runner does today, and leave no open PR without a decision.

Numbers to reach:
- 11 feature rows in `docs/FEATURE-MAP.md` from `node scripts/feature-map.mjs --json`.
- Every row has a status (works, broken, or untested) and an evidence path that exists.
- 0 open PRs without a decision.

FINISH WHEN: `node scripts/feature-map.mjs` exits 0 and every open PR has a decision or a comment that names the exact owner decision and the options.

## Checks

- `node scripts/feature-map.mjs` exits 0.
- `node --test test/feature-map.test.mjs` passes: clean map exits 0, a row with no evidence fails, `--json` gives valid JSON, a missing proof folder gives untested with the exact reason.
- `node --test test/pr-judge.test.js` passes and the judge workflow keeps its behaviour.
- `npm test` passes and the full suite count is reported against the T-J baseline of 689.
- `node scripts/check-all.mjs --fast` passes.
- Security gate on changed files: gitleaks, osv-scanner, and semgrep with 0 new Critical or High findings. No secret in any file.
- Hostile judge scores every rubric check yes with the prompt "Assume flaws exist. Grade each check yes or no with one line of evidence. No partial credit."

## Stop rules

- The same error 3 times: write the item in FOOTGUNS.md and HANDOVER.md, stop the milestone, and report.
- A usage limit stops the work: write HANDOVER.md with the exact next step and push.
- A judge "no" after 2 re-judge rounds: write the open item in FOOTGUNS.md and HANDOVER.md, leave the PR open, and report.
- Never weaken a check to get a pass. Never merge with a red or missing check. Never force push. Never change repo settings, visibility, Pages, Actions, or branch protection. Never delete an issue, a release, or a branch not created in this run. Never spend money.
