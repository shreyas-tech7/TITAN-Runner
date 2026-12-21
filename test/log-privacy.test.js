import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanLogText } from '../scripts/check-log-privacy.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts', 'check-log-privacy.mjs');

function runOnFixture(content) {
  const dir = mkdtempSync(join(tmpdir(), 'titan-log-fixture-'));
  try {
    writeFileSync(join(dir, 'fixture.log'), content);
    const res = spawnSync(process.execPath, [SCRIPT, '--dir', dir], { cwd: ROOT, encoding: 'utf8' });
    return { ...res, dir };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('log privacy check passes on the clean log fixture', () => {
  const res = spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /clean/);
});

test('log privacy check fails on a token in a log fixture and never prints it', () => {
  const token = ['gsk', 'b'.repeat(24)].join('_');
  const res = runOnFixture(`2026-12-21T00:00:00Z level=info token=${token}\n`);
  assert.equal(res.status, 1);
  assert.match(res.stdout, /secret-token/);
  assert.equal(res.stdout.includes(token), false, 'the matched value must not be printed');
});

test('log privacy check fails on an email address in a log fixture', () => {
  const email = ['person', 'example.invalid'].join('@');
  const res = runOnFixture(`2026-12-21T00:00:00Z level=info user=${email}\n`);
  assert.equal(res.status, 1);
  assert.match(res.stdout, /email-address/);
  assert.equal(res.stdout.includes(email), false);
});

test('log privacy check fails on a phone number in a log fixture', () => {
  const phone = ['(312)', '555', '0199'].join(' ');
  const res = runOnFixture(`2026-12-21T00:00:00Z level=info caller=${phone}\n`);
  assert.equal(res.status, 1);
  assert.match(res.stdout, /phone-or-personal/);
  assert.equal(res.stdout.includes(phone), false);
});

test('log privacy check scans the context graph file and fails on an email address', () => {
  const dir = mkdtempSync(join(tmpdir(), 'titan-graph-privacy-'));
  try {
    const email = ['person', 'example.invalid'].join('@');
    writeFileSync(join(dir, 'context-graph.json'), JSON.stringify({ nodes: [{ id: 'issue:demo#1', title: `Contact ${email}` }] }));
    const res = spawnSync(process.execPath, [SCRIPT, '--dir', dir], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(res.status, 1);
    assert.match(res.stdout, /context-graph\.json:1 email-address/);
    assert.equal(res.stdout.includes(email), false, 'the matched value must not be printed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('log privacy check is wired into scripts/check-all.mjs', () => {
  const text = readFileSync(join(ROOT, 'scripts', 'check-all.mjs'), 'utf8');
  assert.match(text, /scripts\/check-log-privacy\.mjs/);
  const privacy = readFileSync(SCRIPT, 'utf8');
  assert.match(privacy, /join\('data'\)/);
  assert.ok(scanLogText('clean line').length === 0);
});
