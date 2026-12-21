#!/usr/bin/env node
/**
 * @file Log privacy check. Fails when a log fixture holds a token, an email
 * address or a phone number pattern. It prints the rule and the place, never
 * the matched text.
 *
 * Usage: node scripts/check-log-privacy.mjs [--dir <path> ...]
 * Default dirs: state, test/fixtures/privacy and data (including context-graph.json).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { SECRET_PATTERNS } from '../src/lib/redact.js';
import { findPii } from '../src/lib/pii.js';

const ROOT = process.cwd();
const DEFAULT_DIRS = ['state', join('test', 'fixtures', 'privacy'), join('data')];
const TEXT_EXT = /\.(?:log|txt|json|jsonl|md|ya?ml)$/i;
const GENERIC_RUNS = 2;
const STRICT_SECRET_PATTERNS = SECRET_PATTERNS.slice(0, SECRET_PATTERNS.length - GENERIC_RUNS);
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Public bot and reserved example addresses are not personal data.
const EMAIL_ALLOW = /^(?:noreply|no-reply)@|@users\.noreply\.github\.com$|@example\.(?:com|org)$|@github\.com$/i;

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

/**
 * Scan one log text. Returns rule ids and line numbers only.
 * @param {string} text
 * @returns {Array<{ rule: string, line: number }>}
 */
export function scanLogText(text) {
  /** @type {Array<{ rule: string, line: number }>} */
  const hits = [];
  if (typeof text !== 'string' || text.length === 0) return hits;
  for (let i = 0; i < STRICT_SECRET_PATTERNS.length; i += 1) {
    const pattern = new RegExp(STRICT_SECRET_PATTERNS[i].source, STRICT_SECRET_PATTERNS[i].flags);
    let m;
    while ((m = pattern.exec(text)) !== null) {
      if (m[0].length === 0) {
        pattern.lastIndex += 1;
        continue;
      }
      if (m[0].includes('@') && EMAIL_ALLOW.test(m[0])) continue;
      hits.push({ rule: `secret-token-${i}`, line: lineOf(text, m.index) });
    }
  }
  EMAIL_PATTERN.lastIndex = 0;
  let email;
  while ((email = EMAIL_PATTERN.exec(text)) !== null) {
    if (EMAIL_ALLOW.test(email[0])) continue;
    hits.push({ rule: 'email-address', line: lineOf(text, email.index) });
  }
  for (const pii of findPii(text)) {
    hits.push({ rule: `phone-or-personal-${pii.rule}`, line: pii.line });
  }
  return hits;
}

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (TEXT_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

/** @param {string[]} dirs */
export function scanLogDirs(dirs) {
  const findings = [];
  let scanned = 0;
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      let text;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      scanned += 1;
      for (const hit of scanLogText(text)) findings.push({ file: relative(ROOT, file), ...hit });
    }
  }
  return { findings, scanned };
}

function main() {
  const args = process.argv.slice(2);
  const dirs = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dir' && args[i + 1]) {
      dirs.push(args[i + 1]);
      i += 1;
    }
  }
  const targetDirs = dirs.length > 0 ? dirs : DEFAULT_DIRS;
  const { findings, scanned } = scanLogDirs(targetDirs);
  for (const f of findings) console.log(`${f.file}:${f.line} ${f.rule}`);
  if (findings.length > 0) {
    console.error(`log privacy check: ${findings.length} finding(s) in ${scanned} file(s).`);
    process.exit(1);
  }
  console.log(`log privacy check: clean. ${scanned} file(s) scanned.`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) main();
