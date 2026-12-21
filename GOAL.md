# GOAL.md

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
