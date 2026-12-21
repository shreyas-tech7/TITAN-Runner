# Context graph

The context graph shows how TITAN work fits together. A briefing or a question can point at the right repo, issue, decision and doc. The graph comes from free sources only. It runs offline for local data and uses no paid database.

## Shape

The graph file is `data/context-graph.json`. It holds one object with these fields:

- `contract`: the graph shape version. The value is `1`.
- `built_at`: the UTC time of the build. This value is not part of the hash.
- `nodes`: one sorted list of nodes.
- `edges`: one sorted list of directed edges.
- `sources`: the sorted list of inputs.
- `sha256`: the SHA-256 of the sorted node ids.

### Node types

| Type | Meaning | Example id |
| --- | --- | --- |
| `repo` | A public repo on the allow list. | `repo:shreyas-tech7/TITAN-Runner` |
| `issue` | An open issue from the repo. | `issue:shreyas-tech7/TITAN-Runner#78` |
| `pr` | An open pull request from the repo. | `pr:shreyas-tech7/TITAN-Runner#82` |
| `doc` | A Markdown file under `docs/`. | `doc:docs/SAFETY.md` |
| `decision` | A row or entry in `DECISIONS.md`. | `decision:D-002` |
| `goal` | A goal block in `GOAL.md`. | `goal:t2` |
| `project` | The TITAN-Runner project. | `project:titan-runner` |

### Edge types

| Type | Meaning |
| --- | --- |
| `mentions` | One node names another node, doc path or decision id. |
| `depends_on` | A node depends on another doc, decision or issue. |
| `blocks` | A node blocks another doc, decision or issue. |
| `decided_by` | A goal is decided by a Build log decision row. |
| `belongs_to` | A node belongs to a repo or the project. |
| `supersedes` | A decision replaces an older decision. |

### Rules

- The graph holds no personal data except the owner handle `shreyas-tech7`.
- The graph holds no email address, phone number, client name or secret.
- The builder keeps only repos on `config/allow.json`. An unlisted repo is refused.
- Every list is sorted by id or source name.
- Two builds on the same inputs give the same node ids and the same `sha256`.
- The `built_at` stamp never goes into the hash.

## Example

```json
{
  "contract": "1",
  "built_at": "2026-12-21T00:00:00.000Z",
  "nodes": [
    { "id": "goal:t2", "type": "goal", "title": "T2: Context graph", "path": "GOAL.md" },
    { "id": "repo:shreyas-tech7/TITAN-Runner", "type": "repo", "title": "shreyas-tech7/TITAN-Runner" }
  ],
  "edges": [
    { "from": "goal:t2", "to": "repo:shreyas-tech7/TITAN-Runner", "type": "belongs_to" }
  ],
  "sources": ["GOAL.md", "config/allow.json"],
  "sha256": "the hash of the sorted node ids"
}
```

## Commands

- `node scripts/context-graph.mjs --build` writes `data/context-graph.json` and prints one summary line.
- `node scripts/context-graph.mjs --json` prints the graph JSON.
- `node scripts/context-graph.mjs --check` exits 1 when the file is old or the hash does not match a local rebuild. `scripts/check-all.mjs` runs it.
- `node scripts/context-query.mjs --about <text>` lists nodes that mention the text in the title, text, summary, path or id.
- `node scripts/context-query.mjs --neighbors <node-id>` lists direct edges of one node.
- `node scripts/context-query.mjs --stale` lists docs and decisions older than the newest changed node.
- Add `--json` to a query for JSON output. Add `--file <path>` to query another graph file.

## GitHub reads

The local part needs no token. It reads `config/allow.json`, `DECISIONS.md`, `GOAL.md` and `docs/**/*.md`. The generated daily briefs under `docs/briefs/` are output, not graph input, so the graph ignores them.

The builder reads open issues and open pull requests through `src/github.js` only when `GITHUB_TOKEN` is set. The token goes in GitHub Actions secrets only. It never goes into the graph file. The repo loop uses `guardTarget('repo', ...)` so a repo off the allow list is refused with one log line.

## Dashboard read path

`dashboard/app/page.tsx` is a server page. It calls `readContextGraphFile` on `../data/context-graph.json` at build time and passes the graph or null to `DashboardPageClient`. The client bundle makes no graph fetch.

## Privacy

The builder removes secrets, email addresses, phone numbers and card or id runs from node text. It also masks a value that follows a client, customer or account label. It runs the log privacy scan on the result and fails if a finding remains. `scripts/check-log-privacy.mjs` scans `data/` with the other public inputs.

## Dashboard

The Pages dashboard shows a Context panel. The server page reads `data/context-graph.json` at build time with `readContextGraphFile`. It shows node and edge counts, the build stamp, the hash and the 10 most connected nodes. It adds no fetch at render time. When the file is missing, the reader returns null and the panel shows nothing.
