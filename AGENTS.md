# AGENTS.md

Every agent (Claude Code, Cowork, Codex, Hermes) reads this file before it does anything.
Confirm with this first line in your reply: "Read AGENTS.md (version <date>)."

AGENT-RULES START (version 2026-11-30)
These are stand-in rules. The agents-kit installer replaces everything between the
START and END lines with the current shared rules. Do not edit this block by hand.

1. Do not ask questions. If something is not clear, write your assumption and continue.
2. Do not stop until you have a deliverable result.
3. Use free tools and free tiers only. Do not spend money.
4. Skip any step that needs a key, a sign-in or a payment. List it under "Manual steps".
5. Never commit secrets. Keys go in .env (git ignored). List every key in .env.example.
6. Ask before you delete files, rewrite history or change anything you cannot undo.
7. Write the least code that works. Test each step before the next step.
8. Record each real choice (stack, service, data model) in DECISIONS.md.
9. Keep README.md and PROJECT_CONTEXT.md true when setup or commands change.
10. End with a plain recap: what works, what is left, Manual steps.
AGENT-RULES END

## Project notes

Put rules that are only for this project below this line. The installer keeps them.

- Read PROJECT_CONTEXT.md next, then DECISIONS.md, then CLAUDE.md for the repo rules.
- This repo is public. A push is a publication. Every file, Actions log, and issue is public.
- Never put personal data (mail, calendar, notes, chat) in the repo, in `state/`, in an issue, or in a log.
- Never copy content from the private TITAN repo into this repo.
- Never use a branch name that starts with `self-improve/`. The denylist gate blocks it.
- Never force push `main`. Never change branch protection or repo settings.
- Keep every D1 migration additive. Migrations live in `worker/migrations/`.
- An agent action that sends, posts, pays, or deletes needs a human yes. See SCOPE.md.
- Write docs in ASD-STE100 Simplified Technical English. No em dashes and no semicolons in prose.

### Commands

Set `NODE_OPTIONS=--max-old-space-size=1536` (2048 at most). Run one heavy job at a time.

```bash
npm test                          # root tests (node:test, no network)
npm run test:worker               # Worker tests (Node 22.13 or newer, run npm ci in worker/ first)
cd dashboard && npm ci && npx tsc --noEmit && npm test   # dashboard typecheck and tests
cd dashboard && npm run build     # static export to dashboard/out
node scripts/check-all.mjs --fast # static gates: workflows, providers, migrations, schemas, STE, secrets
node scripts/check-all.mjs        # static gates and every test suite
npm run pulse:dry                 # one pulse with fixtures, no network, no GitHub writes
node bin/titan.js doctor          # check the checkout, state files, schemas, and keys
```

There is no ESLint. The static gates in `scripts/` act as the lint step.
Deploy runs only through the workflows `worker-deploy.yml` and `pages-deploy.yml` on `main`.

### Folder map

```
src/            the pulse engine, orchestrator, providers, policy, reviewer gate, tools
bin/titan.js    the operator CLI
worker/         the Cloudflare Worker (routes, connectors, approvals, D1 migrations, tests)
dashboard/      the Next.js static export for GitHub Pages
connectors/     connector manifests and fixtures (Slack, Discord, Telegram, ntfy, and more)
config/         provider catalog, safety rules, quotas
schemas/        the data contract (generated from src/state/schema.js)
state/          the public state database that the pulse commits
scripts/        CI gates and workflow scripts
test/           root tests
evals/          agent behavior cases (cases.jsonl)
docs/           runtime, runbook, security, config, contract, and wave records
.github/        21 workflows (pulse, CI, secret scan, deploys, ops checks)
```
