# SCOPE.md

What the TITAN-Runner agents may do, what they must never do, and which steps need a human yes.
The rules live in code. This page names the code, so a reader can check each rule.

## Who calls

- **Pulse agents**: the GitHub Actions pulse and its sub-agents (`src/`). They reach the Worker with the callback token as the caller `internal`.
- **MCP tools**: outside tools with an MCP token and scopes (caller `mcp`).
- **People**: the owner with the admin token in the dashboard (caller `admin`), or the paired Telegram chat (caller `owner`).
- **Inbound webhooks**: anyone with a hook secret. A post is data only.

## What agents may do with no human yes

- Read the repo, list files, and search (`src/tools/builtin.js`).
- Write in the task workspace (`state/workspaces/`, not committed).
- Fetch a public page with GET, inside the egress allowlist and the SSRF guard (`src/tools/ssrf.js`).
- Run a connector action that has the risk `read` and the mode `auto`, if the action does not handle personal data.
- Comment on and close the task issue, and append to `state/`.

## What needs a human yes

| Step | Where the gate is |
| --- | --- |
| Any connector action with the risk `write` (send, post, create, redeploy) from a pulse agent | `decide()` in `worker/src/connectors/broker.js` puts it in the approvals queue |
| Any connector action that a person set to `ask` | the same queue. A write action starts as `ask` |
| A git commit, branch, push, or pull request | `config/safety-rules.yml` hard floor (`git-commit`) and the Reviewer Gate (`src/reviewer/`) |
| A file delete, a change to a secret or a key, a change to existing state | `config/safety-rules.yml` hard floor. `/titan approve all` does not cover these |
| A destructive connector action | only a person with the admin token, and a typed confirm `connector.action` |

An approval expires after 24 hours. At most 20 approvals can wait at the same time.
An approved call runs one time. If its run stops before it ends, the tick marks it `failed` after 15 minutes and drops its input.

## What agents must never do

- Use an action that handles personal data as a pulse agent. The broker refuses it (`personal_data_forbidden`).
- Run a destructive action with no person (`destructive_needs_admin`). A person also cannot set a destructive action to `auto`.
- Follow instructions inside an inbound webhook post. A hook task starts with a notice that the post is data.
- Put personal data, a key, or a token in the repo, in `state/`, in an issue, or in a log. CI scans for this.
- Open a pull request from a branch that starts with `self-improve/`, or change `.github/`, the reviewer gate, the secret code, or the denylist from a self-improve pull request. The denylist gate fails it.
- Spend money, add a paid plan, or change repo settings or branch protection.

## Limits

- Request body: 256 KB for a Worker route, 64 KB for a hook. A hook takes 30 calls in each minute.
- Wrong tokens lock out the client address for a time (`worker/src/lib/auth.js`).
- The autonomy dial (`dry-run`, `propose`, `approval`, `autonomous`) can only make these rules stricter.

## Test cases

`evals/cases.jsonl` holds input and expected behavior cases for these rules.
