# DECISIONS.md

What we chose and why. Newest entry on top, right after the --- line.
Never delete an entry. If a choice changes, add a new entry and mark the old one
`Status: Replaced by D-00X`.

The older decisions of this repo are in `docs/runner-upgrade/DECISIONS.md` and in `docs/waves/`.

Entry format:

```
## D-00X: Title
- Date: YYYY-MM-DD
- Status: Accepted | Replaced by D-00X
- Decision: what we chose
- Why: the reason
- Options we skipped: what else we looked at, and why not
- Undo cost: low | medium | high, and what undoing would take
```

---

## D-002: Judge workflow calls a free provider from a non-Freebuff family
- Date: 2026-12-21
- Status: Accepted
- Decision: Add `.github/workflows/judge.yml` and `scripts/pr_judge.py`. The script calls Groq, OpenRouter, Gemini, then HF in that order. It posts one comment on the pull request and never edits code.
- Why: Freebuff offers one model family. A judge from the same family grades on a curve. The judge needs a model from another family.
- Options we skipped: A Node script. The brief asks for a small stdlib Python script. A new Worker route. The brief limits the change to the workflow, the script, tests, and fixtures. actions/github-script for the comment. The workflow gate forbids it, so the script posts through the GitHub API with the workflow token.
- Undo cost: low. Revert the merge commit.

## D-001: December 2026 cleanup
- Date: 2026-12-02
- Status: Accepted
- Decision: December 2026 cleanup: standard files, CI checks, fixes listed in PR.
- Why: Every project gets the same agent rules, docs, and safety checks. This repo also had a test that failed after a fixed date, and approvals that could stay approved for ever.
- Options we skipped: A new hygiene workflow (the steps fit in the existing CI job). A path allowlist in .gitleaks.toml (the repo rule allows exact fake values only, so a real key in a test file still fails). A rewrite of the 21 workflows (they work and they pass the workflow gate).
- Undo cost: low. Revert the merge commit.

## Build log

| Date | Milestone | Decision | Why |
| --- | --- | --- | --- |
| 2026-12-21 | T0 | Add `scripts/feature-map.mjs` with 11 rows. A row is works when the code file, the code symbol, and the proof path exist. A missing proof folder gives untested with the exact reason. The script prints a table or JSON and exits 0 only when every row has a status and an existing evidence path. | One machine-checkable map of what really works. |
| 2026-12-21 | T0 | Merge PR 80 (dashboard lockfile semver 7.8.5 to 7.8.6). Dashboard typecheck passed and 135 dashboard tests passed on the PR branch. | Small dependency bump with green checks and a passing local test. |
| 2026-12-21 | T0 | Close PR 4 with a comment. The PR is stale and not small (38 files, 2841 additions) and has no current CI run. | A large old bot PR is not safe to merge without a fresh review. |
| 2026-12-21 | T0 | Keep PR 5 open with a comment that names the owner decision and three options. | The PR is a draft, touches protected paths, and the denylist gate fails by design. |
| 2026-12-21 | T0 | Write `docs/FEATURE-MAP.md` and `docs/TITAN-STATE.md` from the feature map JSON. Park the system memory and radar scan decisions for the owner. | T0 gives a clear state page and leaves open decisions to the owner. |
| 2026-12-21 | T1 | Add default-off switches in `src/security/switches.js` and `worker/src/lib/switches.js`. The pulse, Worker dispatch, Worker mirror, judge comment, deploy and notification paths stay off until a repository variable is `1`. Tests opt in with the same variables. | Every path that can act starts off. A test proves each default. |
| 2026-12-21 | T1 | Add `config/allow.json` and the reader in `src/security/allowlist.js`. The list holds repos, labels, senders and targets. `guardTarget` refuses an unlisted target with one log line. The Worker mirror refuses an unlisted repo and checks the owner account and label. | One list controls what TITAN may touch. No hard-coded target name sits in the intake code. |
| 2026-12-21 | T1 | Add `authorizeIssueTask`. Strict intake requires the repository owner account and a label on the allow list. Keep the older `authorizeActor` path for callers that pass an explicit context. | The owner and label check guards the real pulse and Worker paths without a broad rewrite of existing control tests. |
| 2026-12-21 | T1 | Add `scripts/check-log-privacy.mjs` and the log privacy step in `scripts/check-all.mjs`. Add `test/log-privacy.test.js` and `test/fixtures/privacy`. Write `docs/PRIVACY.md`. | The privacy rule now has a check that fails on a token, an email address or a phone number in a log fixture. |
| 2026-12-21 | T1 | Add `test/safety-wall.test.js`. It reads the changed files and fails on a key-shaped string. Add `config/allow.json` to the deny list. Test each protected path and a push to another branch. Write `docs/SAFETY.md`. | Safety claims need tests. The table names the test that proves each stop. |
| 2026-12-21 | T1 | Add the safety wall row to `scripts/feature-map.mjs` and refresh `docs/FEATURE-MAP.md`, `docs/TITAN-STATE.md` and `GOAL.md` from the script output. | Every count comes from a script. The map now has 12 rows: 10 works, 0 broken, 2 untested. |
| 2026-12-21 | T1 | Round 1 judge fixes: gate `githubClient().dispatch` centrally, enforce the allow list repo, target, sender and label on every issue intake call, remove the label fallbacks, and update fixtures to the allowed repo and owner. | The hostile judge found four gaps: ungated Worker dispatch paths, an unused target guard and sender check, and an owner fallback path. |
| 2026-12-21 | T2 | Store the T2 graph in `data/context-graph.json`. The file holds sorted nodes, sorted edges, `built_at`, sorted sources and a sha256 of the sorted node ids. The hash never includes the build stamp. Use code point string order so two builds give the same result. | The graph must be deterministic and easy to check. A timestamp inside the hash would make every build different. |
| 2026-12-21 | T2 | Read local inputs with no token. Use `GITHUB_TOKEN` only for open issue and pull request reads through new `listOpenIssues` and `listOpenPulls` methods in `src/github.js`. Every requested repo goes through `guardTarget('repo', ...)`. | No new secret and no paid source. The builder needs no token for local work and refuses a repo off the allow list. |
| 2026-12-21 | T2 | Add three read-only queries in `scripts/context-query.mjs` with fixture graph tests. Use plain text by default and JSON with `--json`. | A briefing can ask about text, neighbors or stale docs without a network call or a write. |
| 2026-12-21 | T2 | Bundle `data/context-graph.json` into the dashboard at build time through `dashboard/lib/contextGraph.ts`. Add a Context panel with counts, stamp, hash and 10 most connected nodes. Return nothing when the graph is missing. | The panel adds no fetch at render time and no new connected host. |
| 2026-12-21 | T2 | Sanitize graph text and run the log privacy scan on the graph. Add `data/` to `scripts/check-log-privacy.mjs` and add the graph freshness check to `scripts/check-all.mjs`. | The graph is public data. Private text must not enter it, and the file must stay fresh. |
| 2026-12-21 | T2 | Add the context graph row to `scripts/feature-map.mjs` and refresh `docs/FEATURE-MAP.md`, `docs/TITAN-STATE.md`, `README.md` and `GOAL.md` from script output. | Every count comes from a script. The map now has 13 rows: 11 works, 0 broken and 2 untested. |
| 2026-12-21 | T2 | Round 1 judge fixes: make `dashboard/app/page.tsx` a server page that reads the graph file at build time with `readContextGraphFile`, return null when the file is missing, and pass the graph to `DashboardPageClient`. Mask values after client, customer or account labels in graph text and test a client label in a doc and an issue. | The judge found that a static JSON import fails the build on a missing file and that client names had no guard or test. |
| 2026-12-21 | T3 | Add `scripts/radar.mjs` with 10 pure signal functions, fixture and live scan modes, allow list repo refusal, dedupe by id and sort by severity then id. Each signal returns the 8 fixed fields and keeps the secret value out of evidence. | The radar must find what needs attention with clear evidence and must refuse a repo off the allow list. |
| 2026-12-21 | T3 | Add `test/fixtures/radar/` with 20 planted problems across 10 kinds, noise cases, an answer key and a fixture allow list. Add `scripts/check-radar.mjs` and `scripts/finish-check-radar.mjs` that print TP, FP and FN and exit 0 only when TP is 18 or more out of 20 and FP is 2 or less. Write the fake keys as JSON unicode escapes. | A known answer proves the radar score. The score command is the single source of truth for the milestone. |
| 2026-12-21 | T3 | Add `scripts/brief.mjs` with top 5 items, 3 items that can wait, one repo per item, one next command or link per item, evidence on every item and a 40 line hard cap. Rank by severity then deadline closeness. Read the context graph for each item context. Ignore generated `docs/briefs/` in the context graph input. | The daily brief must be short, useful and fresh. Generated brief notes must not make the graph stale. |
| 2026-12-21 | T3 | Add `.github/workflows/brief.yml` with cron `30 12 * * *`, `workflow_dispatch`, the repo action pins and timeout 10 minutes. Add `scripts/publish-brief.mjs` to commit only `data/brief.json` and `docs/briefs/<date>.md` on the scheduled run, with no commit when nothing changed. Use only the default `GITHUB_TOKEN` for reads. | The brief is ready before 7:30 AM Chicago and a manual run never writes. No new secret and no notification path. |
| 2026-12-21 | T3 | Add the Today panel in `dashboard/components/TodayPanel.tsx` with server-side `readBriefFile`. It shows the top items and returns nothing when the brief file is missing. | The panel adds no fetch at render time and hides cleanly when no brief exists. |
| 2026-12-21 | T3 | Add a timing test that fails when a fixture scan takes 20 seconds or more, and store the real live scan seconds in `data/brief.json` and `docs/briefs/<date>.md`. | The scan must stay fast and the time budget must be visible in the brief. |
| 2026-12-21 | T3 | Replace the radar row in `scripts/feature-map.mjs` with the real radar code and test, refresh `docs/FEATURE-MAP.md`, `docs/TITAN-STATE.md` and `README.md` from script output and add the T3 goal block to `GOAL.md`. | Every count comes from a script. The map now has 13 rows: 12 works, 0 broken and 1 untested. |
| 2026-12-21 | T3 | Round 1 judge fix: make every brief next hint an exact command or link for secret, goal date, missing CI and repo docs. Add visible evidence to the markdown wait list lines and assert exact next prefixes and evidence in the brief test. | The judge found prose next hints and wait lines without evidence. |
| 2026-12-21 | T4 | Add `config/intake-allow.json` with owner logins only and add `scripts/intake.mjs` with `--payload`, `--json`, `--out` and default-off `--push`. The parser accepts only label `buffy:task`, an owner author, an allow-listed repo and the required body fields. It refuses private data with `private_data` and stores no body text. It ignores a PR, a draft, a closed issue and an edit with no title change. | One safe parser puts tasks into one queue without acting on them. |
| 2026-12-21 | T4 | Use `repo#issue_number` as the queue id and write `data/task-queue.json` sorted by deadline then id with no timestamps. Build the queue twice in a test and compare the sha256. Preserve a `done` state in place on a repeat issue. | The same issue twice must give one item and a stable file hash. |
| 2026-12-21 | T4 | Add `test/fixtures/intake/` with 12 scored fake cases, 1 PR payload, 1 closed issue and `expected.json`. Add `scripts/check-intake.mjs` and `scripts/finish-check-intake.mjs` that print the case table and exit 0 only when 12 match, both ignored cases stay ignored and no private value leaks. Use a JSON unicode escape for the fake private email and add no gitleaks ignore. | A known answer and a real command prove the intake rules without a secret scan false positive. |
| 2026-12-21 | T4 | Add `scripts/intake-fetch.mjs` with read-only GET, dry run by default, `--repos` and the default-off switch `TITAN_ENABLE_TASK_INTAKE` read through `isSwitchOn`. With switch off, no token or no access it prints one line, writes nothing and exits 0. | Live reads must be safe, opt in and read only. |
| 2026-12-21 | T4 | Extend `scripts/brief.mjs` with a `Queued tasks` block first for queued tasks with no deadline or a deadline within 14 days and a separate short `Refused tasks` block with the reason. Keep the 40 line cap and test 3 queued plus 1 refused. | The brief shows task work next to radar work and keeps refusals visible. |
| 2026-12-21 | T4 | Add `docs/intake-rules.md`, one short README tasks section, the task intake row in `scripts/feature-map.mjs`, the T4 GOAL block, the SAFETY switch row and refreshed `docs/FEATURE-MAP.md` and `docs/TITAN-STATE.md` from script output. | Every count and rule has one source and the docs match the code. |
| 2026-12-21 | T4 | Round 1 judge fixes: reject impossible calendar dates like `2026-02-31`, keep a repo value only when it has safe owner/repo shape and no private data, scan ignored rows too, and add tests for a private value in the repo line or title and for the CLI output. Strengthen the fixture score leak scan to reject any private pattern in parser output. | The judge found that an impossible date could pass and a private value in the repo line could reach the item id or output. |
