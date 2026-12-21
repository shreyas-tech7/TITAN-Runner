# GOAL.md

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
