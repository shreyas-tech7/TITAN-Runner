#!/usr/bin/env node
/**
 * @file T3 radar score. Runs the scan on the fixture folder and compares with the answer key.
 *
 *   node scripts/check-radar.mjs [--fixtures <dir>] [--json]
 *
 * Exit 0 only when TP is 18 or more out of 20 and FP is 2 or less.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { scanFixtures } from './radar.mjs';

export const DEFAULT_FIXTURES = join('test', 'fixtures', 'radar');

/** Compare a scan result with the expected answer key. */
export function scoreRadar(result, expected) {
  const expRows = Array.isArray(expected?.expected) ? expected.expected : [];
  const expIds = new Set(expRows.map((row) => row.id));
  const gotRows = Array.isArray(result?.signals) ? result.signals : [];
  const gotIds = new Set(gotRows.map((row) => row.id));
  const tp = gotRows.filter((row) => expIds.has(row.id));
  const fp = gotRows.filter((row) => !expIds.has(row.id));
  const fn = expRows.filter((row) => !gotIds.has(row.id));
  const total = expRows.length;
  return {
    tp,
    fp,
    fn,
    total,
    tpCount: tp.length,
    fpCount: fp.length,
    fnCount: fn.length,
    pass: total >= 20 && tp.length >= 18 && fp.length <= 2,
  };
}

/** Run the fixture scan and score it. */
export function checkRadarFixtures(dir = DEFAULT_FIXTURES, opts = {}) {
  const root = resolve(dir);
  const expectedPath = join(root, 'expected.json');
  if (!existsSync(expectedPath)) throw new Error(`radar answer key does not exist: ${expectedPath}`);
  const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
  const start = process.hrtime.bigint();
  const result = scanFixtures(root, {
    now: opts.now ?? expected.now,
    log: opts.log ?? { warn() {} },
    allowPath: opts.allowPath,
  });
  const elapsedSeconds = Number((Number(process.hrtime.bigint() - start) / 1e9).toFixed(3));
  const score = scoreRadar(result, expected);
  return { root, expected, result, score, elapsedSeconds };
}

/** Print the TP, FP and FN table. */
export function renderRadarTable(check) {
  const lines = [];
  lines.push('T3 radar score');
  lines.push('status\tid\tkind\tsubject');
  for (const row of check.score.tp) lines.push(`TP\t${row.id}\t${row.kind}\t${row.subject}`);
  for (const row of check.score.fp) lines.push(`FP\t${row.id}\t${row.kind}\t${row.subject}`);
  for (const row of check.score.fn) lines.push(`FN\t${row.id}\t${row.kind}\t${row.subject ?? ''}`);
  lines.push(`Summary: TP ${check.score.tpCount} / ${check.score.total}, FP ${check.score.fpCount}, FN ${check.score.fnCount}, pass ${check.score.pass ? 'yes' : 'no'}, scan ${check.elapsedSeconds}s`);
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
    check = checkRadarFixtures(flag('--fixtures') ?? DEFAULT_FIXTURES, { now: flag('--now') ?? undefined });
  } catch (err) {
    console.error(`check-radar: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  if (args.includes('--json')) console.log(JSON.stringify({ pass: check.score.pass, tp: check.score.tpCount, fp: check.score.fpCount, fn: check.score.fnCount, total: check.score.total, scan_seconds: check.elapsedSeconds }));
  else console.log(renderRadarTable(check));
  process.exit(check.score.pass ? 0 : 1);
}

const invokedDirectly = process.argv[1] && /[\\/]check-radar\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
