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
