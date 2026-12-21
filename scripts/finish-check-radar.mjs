#!/usr/bin/env node
/**
 * @file T3 finish check. Runs the fixture scan, prints the score table and exits 0 only when TP >= 18/20 and FP <= 2.
 *
 *   node scripts/finish-check-radar.mjs [--fixtures <dir>] [--json]
 */
import { checkRadarFixtures, renderRadarTable, DEFAULT_FIXTURES } from './check-radar.mjs';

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
    console.error(`finish-check-radar: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify({ pass: check.score.pass, tp: check.score.tpCount, fp: check.score.fpCount, fn: check.score.fnCount, total: check.score.total, scan_seconds: check.elapsedSeconds }));
  } else {
    console.log(renderRadarTable(check));
  }
  const ok = check.score.pass;
  process.exit(ok ? 0 : 1);
}

main();
