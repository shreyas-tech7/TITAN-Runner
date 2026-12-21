# Safety wall

This page names the gates, scans and approval paths for TITAN-Runner. It also lists the test that proves each stop.

## Gates and scans

- `src/security/switches.js` `isSwitchOn` reads default-off switches. A path acts only when the value is `1` or `true`.
- `config/allow.json` holds the allowed repos, labels, senders and targets. `src/security/allowlist.js` reads the file.
- `src/security/allowlist.js` `guardTarget` refuses a target not on the list and writes one log line.
- `src/security/allowlist.js` `authorizeIssueTask` requires the owner account on the sender list and a label on the allow list.
- `src/security/authorization.js` `authorizeActor` rejects bots and untrusted authors.
- `src/policy/engine.js` `decide` applies the safety rules and the autonomy level. `src/policy/safetyRules.js` loads `config/safety-rules.yml`.
- `src/reviewer/githubGate.js` `createRestWriter`, `gatedCommit` and `gatedPush` send every GitHub write. `src/reviewer/githubGatePolicy.js` `checkRestWrite`, `checkChangedPaths`, `checkGitPush` and `checkVmCommand` apply the rules.
- `src/denylist.js` `isDenylisted` refuses protected paths. `scripts/check-denylist.mjs` runs this gate in CI.
- `scripts/check-secrets-in-diff.mjs`, `scripts/check-secrets-in-state.mjs` and `scripts/check-log-privacy.mjs` scan for keys and personal data.
- `scripts/check-all.mjs` runs the static gates and the tests.

## Acting paths

| Path | What can act | What it can reach | What stops it | Test that proves the stop |
| --- | --- | --- | --- | --- |
| Pulse | `src/engine/pulse.js` `runPulse` and `.github/workflows/titan-pulse.yml` | Issues, pull requests, labels, state files and the Worker heartbeat | `TITAN_ENABLE_PULSE_WRITES` defaults off and forces a dry run. The state commit and heartbeat steps check `vars.TITAN_ENABLE_PULSE_WRITES`. The policy engine and Reviewer Gate check delivery. | `test/safety-wall.test.js` pulse default, `test/policy-engine.test.js`, `test/github-gate.test.js` |
| Worker | `worker/src/tick.js` `runTick`, `worker/src/tasks.js` `dispatchQueuedTasks` and `mirrorGithubIssues`, `worker/src/keeper.js` `tickKeeper`, `worker/src/lib/github.js` `githubClient` | GitHub workflow dispatch (`spawn-subagent`, `titan-pulse`, `callback-ping`, `provider-selftest`, `provision-vm`), D1 task queue and issue mirror | `TITAN_ENABLE_WORKER_DISPATCH` and `TITAN_ENABLE_WORKER_MIRROR` default off. `githubClient().dispatch` refuses when the dispatch switch is off. The mirror checks the allow list repo, sender and label. The Worker needs `GITHUB_PAT`. | `worker/test/safety-wall.test.mjs`, `worker/test/callback.test.mjs` |
| Issue to task | `src/issueSync.js` `syncIssuesIntoTasks` | Task queue, labels and comments | `guardTarget` refuses an unlisted repo or target with one log line. `authorizeIssueTask` requires the owner account on the sender list and an allowed label. Every caller uses `config/allow.json`. Unauthorized issues get no model call and no comment. | `test/safety-wall.test.js` allow list and owner check, `test/authorization.test.js` |
| Judge workflow | `.github/workflows/judge.yml` and `scripts/pr_judge.py` `main` | One comment on a public pull request of the owner | The script refuses a private or foreign repo. It needs a provider key. `TITAN_ENABLE_JUDGE_COMMENT` defaults off. It never edits code. | `test/pr-judge.test.js` |
| Deploy path | `.github/workflows/worker-deploy.yml` and `.github/workflows/pages-deploy.yml` | Cloudflare Worker and GitHub Pages | Both deploy jobs check `if: vars.TITAN_ENABLE_DEPLOY == '1'`. The workflows use least privilege. The Pages build runs `scripts/check-public-pii.mjs`. | `test/safety-wall.test.js` deploy default, `test/workflows.test.js` |
| Notifications | `worker/src/connectors/notifyRouter.js` `deliver` and `routeEvents` | Telegram, Discord, Slack, ntfy and outbound webhooks | `TITAN_ENABLE_NOTIFY` defaults off. Rules check event type, severity, quiet hours and dedupe. The broker applies rate limits. | `worker/test/safety-wall.test.mjs`, `worker/test/telegram-router-mcp.test.mjs` |

## Defaults

A missing switch keeps the path off. The owner sets one repository variable to `1` to enable a path. Worker variables come from the same repository variables at deploy time.

| Switch | Default | Path |
| --- | --- | --- |
| `TITAN_ENABLE_PULSE_WRITES` | off | Pulse writes, comments, labels and state commit |
| `TITAN_ENABLE_WORKER_DISPATCH` | off | Worker task dispatch and pulse keeper dispatch |
| `TITAN_ENABLE_WORKER_MIRROR` | off | Worker issue mirror into D1 |
| `TITAN_ENABLE_NOTIFY` | off | Notification sends |
| `TITAN_ENABLE_JUDGE_COMMENT` | off | Judge comment post |
| `TITAN_ENABLE_DEPLOY` | off | Worker and Pages deploy jobs |
| `TITAN_ENABLE_TASK_INTAKE` | off | Read path for tasks from projects-hq issues |

## Protected paths

TITAN must never touch these paths in an automated change:

- `.github/workflows/judge.yml` and other `.github/` files.
- Worker secrets and other `worker/` files.
- `config/allow.json`, the allow list itself.
- Any branch other than the run branch. The self-improve flow may push only to its own `self-improve/` branch.
