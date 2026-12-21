#!/usr/bin/env node
/**
 * @file T4 finish check. Runs the intake fixtures, prints the table and exits
 * 0 only when all 12 cases match, both ignored cases stay ignored and no
 * private string leaks.
 *
 *   node scripts/finish-check-intake.mjs [--fixtures <dir>] [--json]
 */
import { runIntakeCheck, renderIntakeTable, DEFAULT_FIXTURES } from './check-intake.mjs';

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
    console.error(`finish-check-intake: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify({ pass: check.pass, matched: check.matched, total: check.total, ignored: check.ignoredRows.length, leaks: check.leaks.length }));
  } else {
    console.log(renderIntakeTable(check));
  }
  process.exit(check.pass ? 0 : 1);
}

main();
