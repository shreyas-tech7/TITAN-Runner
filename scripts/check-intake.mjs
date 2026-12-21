#!/usr/bin/env node
/**
 * @file T4 intake score. Runs every fixture payload through the parser and
 * compares the result with the answer key.
 *
 *   node scripts/check-intake.mjs [--fixtures <dir>] [--json]
 *
 * Exit 0 only when all 12 scored cases match, both ignored cases stay ignored
 * and no refused private payload leaks a private string into the output.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadAllowList } from '../src/security/allowlist.js';
import { hasPrivateData, loadIntakeAllow, processInput } from './intake.mjs';

export const DEFAULT_FIXTURES = join('test', 'fixtures', 'intake');

function readJson(path, label) {
  if (!existsSync(path)) throw new Error(`${label} does not exist: ${path}`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Run every fixture case and score it against expected.json. */
export function runIntakeCheck(dir = DEFAULT_FIXTURES, opts = {}) {
  const root = resolve(opts.root ?? process.cwd());
  const fixtures = resolve(dir);
  const expected = readJson(join(fixtures, 'expected.json'), 'intake answer key');
  const allow = loadAllowList(join(root, 'config', 'allow.json'));
  const intakeAllow = loadIntakeAllow(join(root, 'config', 'intake-allow.json'));
  const rows = [];
  const ignoredRows = [];
  const leaks = [];
  const privateOutput = [];

  for (const row of expected.cases ?? []) {
    const payload = readJson(join(fixtures, row.file), `fixture ${row.file}`);
    const result = processInput(payload, { allow, intakeAllow, existingItems: [] });
    const item = result.items[0] ?? null;
    const actualState = item ? item.state : result.ignored.length > 0 ? 'ignored' : 'missing';
    const actualReason = item?.refuse_reason ?? result.ignored[0]?.reason ?? null;
    const ok =
      actualState === row.expected_state &&
      actualReason === (row.expected_reason ?? null) &&
      result.items.length === (row.expected_state === 'ignored' ? 0 : 1) &&
      (!item || (item.issue_number === row.issue_number && item.repo === row.repo));
    rows.push({
      case: row.case,
      case_id: row.file,
      expected_state: row.expected_state,
      expected_reason: row.expected_reason ?? null,
      actual_state: actualState,
      actual_reason: actualReason,
      ok,
    });
    const outputText = JSON.stringify(result);
    privateOutput.push(outputText);
    if (hasPrivateData(outputText)) leaks.push({ case: row.case, rule: 'private pattern in parser output' });
    for (const forbidden of row.private_forbidden ?? []) {
      if (outputText.includes(forbidden)) leaks.push({ case: row.case, rule: 'private value in parser output' });
    }
  }

  for (const row of expected.ignored ?? []) {
    const payload = readJson(join(fixtures, row.file), `fixture ${row.file}`);
    const result = processInput(payload, { allow, intakeAllow, existingItems: [] });
    const ignored = result.ignored[0] ?? null;
    const actualState = result.items.length > 0 ? result.items[0].state : ignored ? 'ignored' : 'missing';
    const actualReason = ignored?.reason ?? null;
    const ok =
      result.items.length === 0 &&
      actualState === row.expected_state &&
      actualReason === (row.expected_reason ?? null);
    ignoredRows.push({
      case: row.case,
      case_id: row.file,
      expected_state: row.expected_state,
      expected_reason: row.expected_reason ?? null,
      actual_state: actualState,
      actual_reason: actualReason,
      ok,
    });
  }

  const matched = rows.filter((row) => row.ok).length;
  const ignoredMatched = ignoredRows.filter((row) => row.ok).length;
  const pass =
    rows.length === 12 &&
    matched === 12 &&
    ignoredRows.length === 2 &&
    ignoredMatched === 2 &&
    leaks.length === 0;
  return {
    root,
    expected,
    rows,
    ignoredRows,
    leaks,
    matched,
    ignoredMatched,
    total: rows.length,
    pass,
    privateOutput,
  };
}

/** Print the case, expected state and actual state table. Never prints payload text. */
export function renderIntakeTable(check) {
  const lines = [];
  lines.push('T4 intake score');
  lines.push('case\texpected\tactual\treason');
  for (const row of check.rows) {
    const reason = row.actual_reason ?? '-';
    lines.push(`${row.case}\t${row.expected_state}\t${row.actual_state}${row.ok ? '' : ' MISMATCH'}\t${reason}`);
  }
  for (const row of check.ignoredRows) {
    lines.push(`${row.case}\t${row.expected_state}\t${row.actual_state}${row.ok ? '' : ' MISMATCH'}\t${row.actual_reason ?? '-'}`);
  }
  lines.push(`Summary: matched ${check.matched} / ${check.total}, ignored ${check.ignoredMatched} / ${check.ignoredRows.length}, private leaks ${check.leaks.length}, pass ${check.pass ? 'yes' : 'no'}`);
  return lines.join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  let check;
  try {
    check = runIntakeCheck(flag('--fixtures') ?? DEFAULT_FIXTURES, { root: flag('--root') ?? process.cwd() });
  } catch (err) {
    console.error(`check-intake: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify({ pass: check.pass, matched: check.matched, total: check.total, ignored: check.ignoredRows.length, leaks: check.leaks.length }));
  } else {
    console.log(renderIntakeTable(check));
  }
  process.exit(check.pass ? 0 : 1);
}

const invokedDirectly = process.argv[1] && /[\\/]check-intake\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
