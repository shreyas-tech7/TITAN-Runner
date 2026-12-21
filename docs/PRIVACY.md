# Privacy wall

## Rule

TITAN-Runner is a public repository. No client data and no personal data may reach a log, a workflow output, a public state file or the dashboard. This rule covers email addresses, phone numbers, chat ids, real names of clients and secrets.

## What we store

- Task text: title, prompt and result summary. The code runs `redactString` and `scrubForState` before it writes a task or a run record.
- Run records: state, model names, token counts, output previews and a markdown summary. They live in `state/runs/`.
- Events: a structured event log with task ids and outcomes. It lives in `state/events/`.
- Pulse health: heartbeat, budget, counter and failure fields. They live in `state/`.
- Worker data: events, task rows, notification delivery rows and connector records in D1. Secrets stay in sealed boxes.
- Dashboard output: a static export of public state and Worker read routes. The build runs `scripts/check-public-pii.mjs` before upload.

## Where it lives

- `state/` in this public repository: public state files, run records, events, approvals and logs.
- GitHub Actions run logs: stdout and stderr from the pulse and other workflows.
- Cloudflare D1: Worker events, tasks, notify deliveries and connector data.
- GitHub Pages: the built static dashboard in `dashboard/out`.

## How long we keep it

- Events: 14 days by default. The switch is `TITAN_EVENTS_RETENTION_DAYS`.
- Run records: the newest 60 files and 14 days. Older files move to the monthly archive. The switches are `TITAN_MAX_RUN_FILES` and `TITAN_RUNS_KEEP_DAYS`.
- Tasks: 30 days in the active file. Older tasks move to the archive. The switch is `TITAN_TASK_RETENTION_DAYS`.
- Worker D1 rows: the retention job in `worker/src/retention.js` removes old rows. The 6-hour cron calls it.

## How to delete data

1. Remove the row or file in a normal pull request. Do not use an automated job for a private record.
2. For D1, delete the row with the owner token and a small SQL statement. Then confirm the read route no longer returns it.
3. For a leaked secret, rotate the secret in Actions secrets or Worker secrets. Then remove the value from git history with the owner's approval.
4. Run `node scripts/check-public-pii.mjs --dir state --dir dashboard/out` and `node scripts/check-log-privacy.mjs`. Both commands must exit 0.

## Checks

- `scripts/check-public-pii.mjs` scans `state/`, the Pages export and, with `--issues`, issues and comments. It looks for phone numbers, chat ids, social security numbers, card numbers and key-shaped strings.
- `scripts/check-log-privacy.mjs` scans log fixtures, `state/` and `data/` for tokens, email addresses and phone number patterns. The `data/` scan covers `data/context-graph.json`. It prints the rule and the place, never the matched text. `scripts/check-all.mjs` runs this check.
- `test/log-privacy.test.js` proves the check fails on a token, an email address and a phone number, and passes on a clean fixture.
- `test/safety-wall.test.js` reads the changed files and fails on a key-shaped string.
