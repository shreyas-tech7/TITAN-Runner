#!/usr/bin/env node
/**
 * @file Commits and pushes the brief files from the scheduled workflow.
 *
 * It stages only `data/brief.json` and `docs/briefs/<YYYY-MM-DD>.md`.
 * It exits 0 with no commit when neither file changed.
 * It refuses any other path and any line that looks like a secret.
 * Every commit and push goes through the Reviewer Gate.
 *
 * Usage: node scripts/publish-brief.mjs --message "chore(brief): morning brief 2026-12-21"
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SECRET_PATTERNS } from '../src/lib/redact.js';
import { gatedCommit, gatedPush } from '../src/reviewer/githubGate.js';

const ROOTS = ['data/brief.json', 'docs/briefs'];

function allowedPath(path) {
  return path === 'data/brief.json' || /^docs\/briefs\/\d{4}-\d{2}-\d{2}\.md$/.test(path);
}

function secretInFile(path) {
  if (!existsSync(path)) return false;
  const text = readFileSync(path, 'utf8');
  for (const pattern of SECRET_PATTERNS.slice(0, -3)) {
    const re = new RegExp(pattern.source, pattern.flags);
    if (re.test(text)) return true;
  }
  return false;
}

function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--message');
  const message = i >= 0 ? args[i + 1] : null;
  if (!message) {
    console.error('publish-brief: --message is required.');
    return 1;
  }
  const root = process.cwd();
  const runGit = (gitArgs, opts = {}) =>
    execFileSync('git', gitArgs, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      ...opts,
    }).trim();
  const changed = runGit(['status', '--porcelain', '--', 'data/brief.json', 'docs/briefs'])
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^[A-Z?]{1,2}\s+/, '').trim());
  if (changed.length === 0) {
    console.log('publish-brief: nothing to commit.');
    return 0;
  }
  for (const path of changed) {
    if (!allowedPath(path)) {
      console.error(`publish-brief: refused path outside the brief files: ${path}`);
      return 1;
    }
    if (secretInFile(resolve(root, path))) {
      console.error(`publish-brief: refused secret-shaped text in ${path}`);
      return 1;
    }
  }
  runGit(['add', '--', 'data/brief.json', 'docs/briefs']);
  const staged = runGit(['diff', '--cached', '--name-only']).split('\n').map((s) => s.trim()).filter(Boolean);
  if (staged.length === 0) {
    console.log('publish-brief: nothing to commit.');
    return 0;
  }
  for (const path of staged) {
    if (!allowedPath(path)) {
      console.error(`publish-brief: refused staged path outside the brief files: ${path}`);
      return 1;
    }
  }
  try {
    gatedCommit({ message, roots: ROOTS, git: runGit });
  } catch (err) {
    console.error(`publish-brief: commit blocked: ${err instanceof Error ? err.message : err}`);
    return 1;
  }
  const ref = process.env.GITHUB_REF_NAME || runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  let pushed = false;
  for (let attempt = 1; attempt <= 3 && !pushed; attempt += 1) {
    try {
      try {
        runGit(['pull', '--rebase', '--quiet', 'origin', ref]);
      } catch {
        try {
          runGit(['rebase', '--abort']);
        } catch {
          // nothing to abort
        }
      }
      gatedPush({ ref, from: 'HEAD', roots: ROOTS, currentRef: ref, git: runGit });
      pushed = true;
    } catch (err) {
      if (attempt === 3) {
        console.error(`publish-brief: push failed after 3 tries: ${err instanceof Error ? err.message : err}`);
        return 1;
      }
    }
  }
  console.log(`publish-brief: pushed to ${ref}.`);
  return 0;
}

process.exit(main());
