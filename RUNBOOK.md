# RUNBOOK.md

This page is the short version. The full incident guide is `docs/RUNBOOK.md`.
`titan` means `node bin/titan.js`.

## Start

1. The pulse starts by itself every 15 minutes (`.github/workflows/titan-pulse.yml`). The Worker keeper also starts it when the heartbeat is late.
2. To run one pulse now, open Actions, then TITAN Pulse, then Run workflow.
3. To run one pulse on your computer with no network, run `npm run pulse:dry`.
4. To run the dashboard on your computer, run `cd dashboard && npm ci && npm run dev`. Stop the dev server when you finish.

## Stop

1. Turn on the kill switch. Open Actions, then TITAN Control, then Run workflow with action `kill-switch` and target `on`.
2. Cancel a pulse that runs now in Actions.
3. To stop the cron, disable the TITAN Pulse workflow. The dead-man workflow then files an alert issue after 24 hours. That is the expected result.
4. To start again, set the kill switch to `off`.

See `docs/RUNBOOK.md` for softer brakes (drain, safe mode, autonomy levels).

## Deploy

- The Worker deploys from `.github/workflows/worker-deploy.yml` after a merge to `main`.
- The dashboard deploys from `.github/workflows/pages-deploy.yml` to GitHub Pages. The deploy stops if the built site holds personal data.
- Never deploy from a laptop with secrets in a shell history.

## Roll back

1. Revert the merge commit on `main` with a pull request. Do not force push.
2. Wait for the deploy workflows to run again.
3. For a Worker problem, you can also roll back in the Cloudflare dashboard (Workers, then titan-runner-brain, then Deployments).
4. D1 migrations are additive. A rollback of code does not need a rollback of the database.

## Check health

- Worker: `GET /version` (public) and `GET /health/full` (admin token). See `docs/HEALTH.md`.
- Pulse: the badge at `/badge/pulse` and `state/heartbeat.json`.
- Local: `node bin/titan.js doctor`.
- Actions: the latest runs of TITAN Pulse, CI, Secret scan, and Deploy dashboard to Pages.

## Rotate a key (the owner does these steps)

1. Make a new key at the provider. Remove the old key at the provider first if it leaked.
2. Put the new value in the GitHub Actions secret with the same name, or in the dashboard Keys page for a provider key.
3. For a Worker secret, run `wrangler secret put NAME` in `worker/`, or update it in the Cloudflare dashboard.
4. For the callback token, use "Repair runner callbacks" in the dashboard Settings.
5. Run the Provider self-test workflow, and check `/health/full`.
6. Never paste a key into an issue, a commit, or a chat. See `docs/SECURITY.md` and `docs/KEYS.md`.

## Common errors

| What you see | What to do |
| --- | --- |
| A Worker test fails with a date error | A test used a fixed date. Use a time relative to now. |
| `401` from a Worker route | The wrong token type. See the token table in `docs/RUNTIME.md`. |
| `429 locked_out` | Too many wrong tokens from one address. Wait for the lockout to end. |
| `503 migrations_failed` | Check the Worker deploy log. A migration did not apply. |
| Pages deploy fails at the personal data check | Find the state file that the check flags, and remove the data. The log does not print it. |
| Secret scan fails | Treat the key as leaked. Rotate it. Do not rewrite history. |
| The pulse is late | See "The pulse is late" in `docs/RUNBOOK.md`. |
