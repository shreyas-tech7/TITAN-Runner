import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'feature-map.mjs');

function run(args = [], cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
}

test('a clean feature map exits 0 and every evidence path exists', () => {
  const res = run();
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /Counts: total \d+, works \d+, broken \d+, untested \d+/);
});

test('--json gives valid JSON with one row for each feature and counts that add up', () => {
  const res = run(['--json']);
  assert.equal(res.status, 0, res.stderr);
  const map = JSON.parse(res.stdout);
  assert.equal(map.ok, true);
  assert.ok(map.rows.length > 0);
  assert.equal(map.counts.total, map.rows.length);
  assert.equal(map.counts.works + map.counts.broken + map.counts.untested, map.counts.total);
  for (const row of map.rows) {
    assert.ok(['works', 'broken', 'untested'].includes(row.status), row.id);
    assert.equal(existsSync(join(REPO_ROOT, row.proof.path)), true, row.id);
  }
});

test('a row with no evidence path fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'titan-feature-map-'));
  try {
    const data = join(dir, 'map.json');
    writeFileSync(
      data,
      JSON.stringify([
        {
          id: 'no-proof',
          name: 'No proof',
          what: 'A row with a missing evidence file.',
          code: [],
          proof: { path: 'test/missing.test.js', kind: 'test' },
        },
      ]),
    );
    const res = run(['--root', dir, '--data', data, '--json']);
    assert.notEqual(res.status, 0);
    const map = JSON.parse(res.stdout);
    assert.equal(map.ok, false);
    assert.equal(map.rows[0].status, 'untested');
    assert.match(map.rows[0].reason, /evidence path does not exist: test\/missing\.test\.js/);
    assert.match(map.errors[0], /evidence path does not exist/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a row whose proof needs a missing folder goes to untested with the exact reason', () => {
  const dir = mkdtempSync(join(tmpdir(), 'titan-feature-map-'));
  try {
    writeFileSync(join(dir, 'proof.txt'), 'proof');
    writeFileSync(
      join(dir, 'map.json'),
      JSON.stringify([
        {
          id: 'needs-deps',
          name: 'Needs deps',
          what: 'A row whose test needs a folder that is not there.',
          code: [],
          proof: { path: 'proof.txt', kind: 'test', requires: ['missing/node_modules'] },
        },
      ]),
    );
    const res = run(['--root', dir, '--data', join(dir, 'map.json'), '--json']);
    assert.equal(res.status, 0, res.stderr);
    const map = JSON.parse(res.stdout);
    assert.equal(map.rows[0].status, 'untested');
    assert.equal(map.rows[0].reason, 'proof cannot run: missing missing/node_modules');
    assert.equal(map.counts.untested, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
