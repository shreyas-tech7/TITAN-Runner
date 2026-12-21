# Task intake rules

TITAN reads tasks from issues in `shreyas-tech7/projects-hq`. It only reads. It never writes, comments on, labels or closes an issue.

## Label and author

- The issue must have the label `buffy:task`.
- The issue author login must be in the owner list in `config/intake-allow.json`.
- The owner list holds logins only. It never holds an email address.
- TITAN ignores a pull request, a draft issue and a closed issue.
- TITAN ignores an edit of an existing task unless the title changed.

## Required body fields

```text
repo: owner/repo
goal: One paragraph about the result.
done when:
- One line for each check.
- A second line is allowed.
deadline: 2026-12-24
```

- `repo` must be on the allow list in `config/allow.json`.
- `goal` is one paragraph.
- `done when` has one or more lines.
- `deadline` is optional. Use an ISO date such as `2026-12-24`.

## Refused reasons and fake examples

### `no_buffy_label`

Example: issue `#9001` has only the label `bug`.

### `no_owner_author`

Example: issue `#9002` has the author login `fake-outsider`.

### `no_done_when`

Example: issue `#9003` has `repo: example-org/example-repo` and `goal: Write a guide.` but no `done when` lines.

### `no_goal`

Example: issue `#9004` has `repo: example-org/example-repo` and `done when: The guide exists.` but no `goal` line.

### `repo_not_allowed`

Example: issue `#9005` has `repo: stranger/private-repo`.

### `private_data`

Example: issue `#9006` has a body with the fake address `fake-user [at] example.invalid`.

TITAN scans the title and body for an email address, a phone-like number or a token-like string. It refuses the task with `private_data` and stores no body text.

## Queue

The parser writes one queue item with the id `repo#issue_number`. The same issue twice updates one item in place. The queue file is `data/task-queue.json`. It is sorted by `deadline` then `id`.

```bash
node scripts/intake.mjs --payload test/fixtures/intake/case01_accept_min.json --json
node scripts/intake.mjs --payload my-issue.json --out data/task-queue.json --push
node scripts/finish-check-intake.mjs
```

`--push` is off by default. Without `--push` the parser writes no queue file.

## Read path switch

`scripts/intake-fetch.mjs` reads open issues with the label `buffy:task`. The switch `TITAN_ENABLE_TASK_INTAKE` is off by default. With no switch, no `GITHUB_TOKEN` or no repo access the script prints one line, writes nothing and exits 0. Dry run is the default. It writes the payload file in the system temp folder and calls the parser without `--push`. The fetch script never writes to GitHub.
