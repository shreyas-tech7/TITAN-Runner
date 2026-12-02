# PROJECT_CONTEXT.md

## Purpose

TITAN-Runner is a free, always-on runner for a multi-agent orchestrator.
A GitHub Actions pulse wakes every 15 minutes, reads a task queue, sends work to free AI providers, and commits the result.
A Cloudflare Worker adds a 1-minute tick, connectors, an approvals queue, and the API for the dashboard.
The repo is public on purpose, because Actions minutes are free for public repos.

## Stack

- Node 20 for the pulse and the scripts (ES modules, no runtime dependencies at the root).
- Cloudflare Worker `titan-runner-brain` with D1 (free plan). Worker tests need Node 22.13 or newer.
- Next.js 15 static export for the dashboard, served by GitHub Pages.
- GitHub Actions for the pulse, CI, the secret scan, deploys, and ops checks (21 workflows).
- Free model providers from `config/providers.catalog.json` (Groq, OpenRouter, Gemini, Hugging Face, and more).

## Where things live

| Part | Path |
| --- | --- |
| Pulse engine | `src/engine/`, entry `src/pulse.js` |
| Orchestrator, router, providers | `src/orchestrator/`, `src/providers/` |
| Policy, approvals, safety rules | `src/policy/`, `config/safety-rules.yml` |
| Reviewer gate for GitHub writes | `src/reviewer/` |
| Worker routes and auth | `worker/src/routes.js`, `worker/src/app.js` |
| Connectors and approvals queue | `worker/src/connectors/`, manifests in `connectors/` |
| Inbound webhooks | `worker/src/connectors/hooks.js` |
| D1 migrations | `worker/migrations/` (additive only) |
| Dashboard | `dashboard/` |
| Public state | `state/` (schemas in `schemas/`) |
| CI gates | `scripts/check-*.mjs` |
| Agent limits | `SCOPE.md`, `evals/cases.jsonl` |

## Current state (2026-12-02)

- Active. The pulse, state maintenance, and host checks run every day.
- Root tests, Worker tests, and dashboard tests pass. The dashboard export builds.
- The CI workflow last ran on `main` on 2026-11-06 (green). Bot commits to `main` do not start it.
- The Pages deploy failed on 2026-11-30 at the personal data check of the built site. A local build of the current `main` passes the same check.
- Eight pull requests are open. Four are Dependabot bumps. Many remote branches are already merged.

## Next work

1. Merge or close the open pull requests.
2. Watch the next Pages deploy. If the personal data check fails again, find the state file that it flags.
3. Decide about the last dev-only `ws` advisory under `wrangler` (no fix without a downgrade).

## Docs to read

- `docs/RUNTIME.md`: how the parts work and which token opens which route.
- `docs/RUNBOOK.md` and `RUNBOOK.md`: what to do when something breaks.
- `docs/SECURITY.md`: secret scans, who may file a task, the reviewer gate.
- `docs/CONTRACT.md` and `docs/DATA_CONTRACT.md`: the API and the state files.
