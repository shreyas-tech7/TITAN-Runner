# TITAN-Runner

![TITAN Pulse Status](https://titan-runner-brain.titan-runner.workers.dev/badge/pulse)

A free, zero-maintenance GitHub Actions "pulse" runner for a multi-agent
orchestrator. No server, no credit card, nothing to keep running on your own
machine — a scheduled workflow wakes up every 15 minutes, checks a task
queue, dispatches work across free-tier AI providers, and commits the
result back to this repo.

**This repository is intentionally public.** GitHub Actions is free and
unlimited on public repos; a private repo gets a 2,000-minutes/month budget
that a 15-minute cron burns through almost immediately. Being public is
what makes "free forever" true — see the Security section below for what
that costs you.

Live dashboard: `https://<owner>.github.io/TITAN-Runner/` (once GitHub
Pages is enabled — see docs/RUNTIME.md).

Try the read-only demo with sample data at `https://shreyas-tech7.github.io/TITAN-Runner/?demo=1`.

## Architecture diagram

```mermaid
flowchart LR
  subgraph Browser["Browser (GitHub Pages)"]
    UI["Static Next.js Dashboard\n(/, /chat, /connectors, /keys, /health, /how-it-works)"]
  end
  subgraph Edge["Cloudflare Worker + D1 (titan-runner-brain)"]
    API["Route Table & Lockout"]
    Vault["AES-256-GCM Vault (CONNECTOR_KEK)"]
    Broker["15-Connector Broker & Approvals"]
    MCP["Dual-Era MCP Server + OAuth 2.1 PKCE"]
    Chat["Instant Chat SSE + Failover"]
    Cron["1-min Tick (Tasks, Schedules, Keeper)"]
  end
  subgraph Runner["GitHub Actions Compute"]
    Pulse["titan-pulse.yml (15m)"]
    Sub["spawn-subagent.yml"]
    Proof["provider-selftest.yml"]
  end
  UI -->|"X-Titan-Auth"| API
  API --> Vault
  API --> Broker
  API --> MCP
  API --> Chat
  Cron -->|"repository_dispatch"| Pulse
  Cron -->|"workflow_dispatch"| Sub
  API -->|"crypto_box_seal + dispatch"| Proof
  Pulse -->|"X-Titan-Callback"| API
  Sub -->|"X-Titan-Callback"| API
  Proof -->|"X-Titan-Callback"| API
```

## Wave 12 guides

- [Keys guide](docs/KEYS.md) shows how to add a free provider key and prove it in a runner.
- [Connectors guide](docs/CONNECTORS.md) covers the 15 built-in connectors, the vault, and the personal data wall.
- [MCP guide](docs/MCP.md) covers Claude Code Bearer setup and Claude app OAuth 2.1 with PKCE.
- [Health Center guide](docs/HEALTH.md) covers the setup checklist, callback tokens, and the pulse keeper.

## Context graph

The context graph shows how TITAN work fits together. It joins the allowed repo, open issues, open pull requests, docs, decisions and goals into `data/context-graph.json`. The builder uses free local inputs and the existing GitHub client with a token for GitHub reads. The file has sorted nodes and edges, a build stamp and a hash of the sorted node ids. Run `node scripts/context-graph.mjs --build` to build it and `node scripts/context-graph.mjs --check` to check freshness. Read-only queries are in `scripts/context-query.mjs`. The Pages dashboard has a Context panel that reads the file at build time. See [Context graph](docs/CONTEXT-GRAPH.md).

## Morning brief

The radar scan finds what needs attention and the brief builder ranks the results. Run `node scripts/radar.mjs --scan` to write `data/radar.json` and run `node scripts/brief.mjs --build` to write `data/brief.json` and `docs/briefs/<YYYY-MM-DD>.md`. The brief has the top 5 items, 3 items that can wait, one repo per item and one next command or link per item. The workflow `.github/workflows/brief.yml` runs at 6:30 AM Chicago in winter and commits the brief files only when they changed. The Pages dashboard has a Today panel that reads `data/brief.json` and hides when the file is missing. Score the fixture set with `node scripts/finish-check-radar.mjs`. See [Radar fixtures](test/fixtures/radar/README.md).

## Tasks from issues

TITAN can read a task from one issue in `shreyas-tech7/projects-hq` with the label `buffy:task`. The owner login must be in `config/intake-allow.json` and the repo must be in `config/allow.json`. The parser checks the body fields `repo`, `goal`, `done when` and optional `deadline`, refuses private data, and writes one stable queue to `data/task-queue.json`. The brief lists queued tasks first when a deadline is within 14 days and has a short `Refused tasks` block. The fetch path `scripts/intake-fetch.mjs` only reads issues and stays off until `TITAN_ENABLE_TASK_INTAKE` is `1`. Nothing runs on its own. Run `node scripts/finish-check-intake.mjs` to score the 12 fixture cases. See [Task intake rules](docs/intake-rules.md).

## Daily assistant guides

- [Assistant home screen](docs/HUD.md) describes the AI core, the Systems Deck, and the system pill.
- [Ops services](docs/OPS.md) covers the usage ledger and free quota meter, the nightly provider canary, the weekly golden task eval, the post-mortems, the host status and alerts, the doorbell, and the Ops page of the dashboard.
- [Shared contract](docs/CONTRACT.md) is the contract with TITAN. Both sides build to it.
- [Security](docs/SECURITY.md) covers secret scanning, workflow and Issue hardening, the Reviewer Gate for every GitHub write, Worker sessions, the VM fleet, and state hygiene.

## How it works, in one paragraph

File a task through the dashboard or as a GitHub issue labeled `titan-task`
(from an authorized author — see Security). Within 15 minutes, the next
scheduled pulse (`.github/workflows/titan-pulse.yml`) picks it up, plans
it into steps, runs each step on a free-tier model (Groq, Together,
OpenRouter, Gemini, HuggingFace, OpenCode's free catalog — see
`docs/RUNTIME.md`) with jailed tools when a step needs to read the repo,
classifies and retries or parks on every failure instead of storming a
provider, checkpoints after every step so a killed job resumes rather than
restarts, verifies the result with deterministic checks and an independent
judge model, and only then comments the outcome back on your issue and
closes it — or asks you first, depending on the autonomy level. Every
pulse commits its state to `state/` — that's the whole database, since a
GitHub Actions runner is wiped clean after every run. A weekly self-test
re-discovers each provider's live model catalog.

## What is automated, and what still needs a person

| Capability | State | What a person still has to do |
|---|---|---|
| **Safety rules** (`config/safety-rules.yml`) | Automated, always on. Hard-ask floor in code. | Answer `/titan approve` / `deny` when asked; tune the file in a PR from `state/approval-log.jsonl` if you want. |
| **Daily research digest** (`state/digests/<date>-research.md`) | Automated, on by default, once per UTC day inside the existing pulse. Skipped silently if every provider is rate-limited. | At least one provider key must be a repository secret, or it never runs. It is a free model's training knowledge with no web access, so verify what you read. `TITAN_RESEARCH=0` turns it off. |
| **Zapier / Make.com intake** (`docs/ZAPIER_MAKE.md`) | The normalizing of automation-created `titan-task` issues is automated. No server, no webhook endpoint. | Build the Zap or scenario in Zapier's or Make's own UI, and connect a GitHub account that is authorized to file tasks. |
| **Hermes agent cluster** | **Client code and tests only.** No instance exists and nothing in the pulse calls it. | Provision the services, add the secrets, make a reviewed workflow edit, run `titan hermes ping`. See `docs/RUNTIME.md`. |
| **Dashboard "Research & safety" panel** | Deploys with the next push to `main` that touches `dashboard/**`; data arrives with the first pulse after that. | Nothing. |

## Security — read this before filing a task

- Everything under `state/` and everything TITAN-Runner posts as an issue
  comment is **world-readable, forever**, cached and indexed by search
  engines regardless of a later edit or revert. Do not put a password, an
  API key, or anything private into a task.
- Every task and every model response is scanned and scrubbed
  (`src/lib/redact.js`, `scripts/check-secrets-in-state.mjs`) for
  credential-shaped strings and email addresses before it is ever written
  to `state/` or committed — but treat that as a backstop, not a reason to
  paste something sensitive on purpose.
- A Reviewer Gate (`src/reviewer/`) screens every task and every
  self-improvement proposal before it runs, and blocks anything that looks
  destructive (a recursive delete, a force push, a database drop, …) —
  see `docs/RUNTIME.md`'s "Reviewer Gate" section.
- **Some actions always wait for a human** (`config/safety-rules.yml`, see
  `docs/RUNTIME.md`'s "Safety rules"): a git commit (which includes opening
  a self-improvement pull request), a deletion, a change touching
  credentials, or a change to existing `state/` content. That floor is in
  code — it holds even if the rules file is edited, missing or malformed,
  and `/titan approve all` does not clear it. Every approve/deny a human
  makes is logged to `state/approval-log.jsonl`.
- The agent can propose changes to its own code, but only as a draft pull
  request — it can never push straight to `main`, and a fixed denylist
  (`src/denylist.js`) plus a path jail keep it from ever touching
  `.github/`, `package.json`, the reviewer gate, the secret-handling code,
  the policy engine, or the denylist itself. See "Self-improvement" in
  `docs/RUNTIME.md`.
- **Only authorized authors can file tasks**: the repository owner,
  GitHub-verified collaborators, and the logins in the `TITAN_TASK_AUTHORS`
  repository variable. Anyone else's `titan-task` issue is ignored and
  logged, never run. Bots are never trusted. `/titan …` control comments
  follow the same rule.
- **Autonomy is a dial, not a switch** (`docs/RUNBOOK.md`): `dry-run`
  (reads only), `propose` (asks before anything external), `approval`
  (asks before every write), `autonomous`. Set with the *TITAN Control*
  workflow; a kill switch, a drain, and a safe mode are one dispatch away.
  Every side effect the engine causes is decided by the policy engine and
  audited in `state/events/`.
- **Tools are jailed**: a step can read and search this checkout (never
  `.git/`, `node_modules/`, or a credential-shaped file), write only to its
  own scratch workspace, and fetch only https hosts on the operator's
  `TITAN_EGRESS_ALLOWLIST` (empty by default = nothing), resolved to public
  addresses only, with no redirects. It cannot run a shell.
- **Tokens pasted into the dashboard stay in the tab.** The admin token and
  the GitHub token go to `sessionStorage` unless you tick "Remember on this
  device", and a provider key goes straight to the Worker, which seals it
  into a GitHub secret and never sends it back. The page carries a Content
  Security Policy that limits where it can send data. See
  `docs/SECURITY-WAVE11.md` for the review, the fixes, and what stays open.

## Give it a task

Three ways:

1. **The dashboard's "+ New task" button** opens an in-page form (title,
   description, priority, routing hint) and files it directly — no
   redirect to GitHub. Paste a fine-grained PAT into Settings once
   (scoped to this repo, Issues: Read and write) to file, cancel, and
   retry tasks from the dashboard itself; without one, the modal still
   validates your input and hands you the exact issue body to file
   yourself, with a pre-filled link.
2. **Open an issue** using the "TITAN task" template directly on GitHub.
   Add the `titan-self-improve` label if you want the result as a pull
   request against this repo instead of a one-off answer.
3. **Run it right now**, without waiting for the cron: Actions tab ->
   "TITAN Pulse" -> "Run workflow" -> fill in "Task text".

While it runs, comment on the issue (authorized users only): `/titan
cancel`, `/titan pause`, `/titan resume`, `/titan retry`, `/titan priority
urgent`, `/titan approve <key>` / `/titan deny <key>` when the runner asks.
The hidden YAML block also takes `dependsOn: issue-12`, `deadline:
<ISO 8601>`, and `ttlHours: 48`.

## Run it locally

```bash
npm install
npm run pulse:dry           # zero network calls, zero GitHub writes, fixtures only
node bin/titan.js simulate --pulses 3     # scripted fake provider + fake GitHub, no network
node bin/titan.js explain issue-1 --state /tmp/titan-sim-…   # why a task is where it is
node bin/titan.js doctor    # checkout, state files, schemas, keys
node bin/titan.js bench     # the benchmark harness (bench/results/)
npm test                    # root tests, same zero-network guarantee
```

Copy `.env.example` to `.env` (or export the same variables) and unset
`TITAN_DRY_RUN` to hit real providers with real keys. Every knob is in
`docs/CONFIG.md`.

## Status

Active. The pulse, state maintenance, and host checks run every day on `main`.
See `PROJECT_CONTEXT.md` for the current state and the next work.

## Test

Set `NODE_OPTIONS=--max-old-space-size=1536`. Run one suite at a time.

```bash
npm test                                   # root tests
cd worker && npm ci && npm test            # Worker tests (Node 22.13 or newer)
cd dashboard && npm ci && npx tsc --noEmit && npm test   # dashboard
node scripts/check-all.mjs --fast          # the static CI gates
```

## Deploy

A merge to `main` deploys the Worker (`worker-deploy.yml`) and the dashboard (`pages-deploy.yml`).
Do not deploy by hand. `RUNBOOK.md` tells how to roll back.

## Environment variables

`.env.example` lists every name that the code reads. It holds names only.
In Actions, the values are repository secrets or variables. The Worker values are Wrangler secrets.
The main groups are the provider keys (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `HF_API_KEY`, and more), the Worker values (`TITAN_WORKER_URL`, `OPS_TOKEN`, `GITHUB_PAT`, `CONNECTOR_KEK`), and the runtime limits (`TITAN_*`).

## Known issues

- The CI workflow does not run on bot commits to `main`. It last ran on `main` on 2026-11-06.
- The Pages deploy failed on 2026-11-30 at the personal data check of the built site. A local build of `main` passes.
- `npm audit` reports a dev-only `ws` advisory under `wrangler`. The only fix is a downgrade.

## Repository layout

```
src/engine/       the pulse engine: runPulse, orchestration, checkpoints, side-effect ledger, budget
src/task/         lifecycle state machine, leases, reconciliation
src/reliability/  failure taxonomy, retry policy, output repair, loop detection, quota ledger
src/tools/        the tool registry, built-in tools, SSRF guard
src/policy/       the policy engine (autonomy levels, approvals), the safety rules, the approval log
src/research/     the daily research digest
src/verify/       deterministic checks, the judge, verification
src/control/      /titan command grammar, control-plane dispatch and CLI
src/observability/ event log, derived views, explain/replay
src/state/        schemas, versioned validated store, migrations, paths
src/security/     intake authorization
src/fakes/        scripted fake provider and fake GitHub (simulation, harness, tests)
src/orchestrator/ decomposer, scheduler, router, synthesizer, capability registry, Hermes cluster client
src/providers/    the five free-tier adapters, registry failover, health/breakers
src/ops/          the shared ops services: quota and routing rules, canary, golden task eval, post-mortems, host probe, doorbell
src/reviewer/     the Reviewer Gate
bin/titan.js      the operator CLI
bench/            the benchmark harness, scenarios, results (before/after)
config/           safety-rules.yml, research-topics.yml (read by the pulse), quotas.json (free limits with their source and date)
schemas/          the data contract (exported from src/state/schema.js)
state/            the database (see docs/DATA_CONTRACT.md)
dashboard/        static Next.js export published to GitHub Pages
scripts/          CI gates (denylist, secret scans, workflow lint, schema check), rollup, dead-man
worker/           the Cloudflare Worker sub-agent coordinator + Railway VM-fleet routes
test/             unit, integration, crash, concurrency, security, contract tests (node:test)
.github/          workflows: pulse, control, CI, gitleaks, state maintenance, Pages deploy, keep-alive, dead-man, self-test, spawn-subagent,
                  worker-deploy, vm-agent, and the ops workflows (canary, eval, host status, doorbell)
docs/             RUNTIME.md (how it works), RUNBOOK.md (when it breaks), CONFIG.md (every knob),
                  DATA_CONTRACT.md (every file), ZAPIER_MAKE.md (wiring Zapier/Make to the issue queue),
                  runner-upgrade/ (the upgrade's own record)
```

**Always-on sub-agent cluster**: a second, additional layer — a Cloudflare
Worker ticking every minute, backed by D1, dispatching to GitHub Actions —
sits alongside the 15-minute pulse above without replacing it. Reuses the
same five provider adapters and the same Reviewer Gate; never bypasses
either. See docs/RUNTIME.md's "Always-on sub-agent cluster" section.

## What this is not

It is not a hosted chat product.
It does not hold a live connection open. The dashboard polls the Worker.
The dashboard sign-in is for the owner only.
See the "Real-time is gone" section of `docs/RUNTIME.md` for the details.

## License

MIT — see `LICENSE`.
