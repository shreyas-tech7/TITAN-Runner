import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_FIXTURES as RADAR_FIXTURES,
  checkRadarFixtures,
  scoreRadar,
} from '../scripts/check-radar.mjs';
import {
  ageDays,
  dedupeAndSort,
  parseGoalDates,
  scanFixtures,
  scanSnapshot,
  signalCiDefault,
  signalDependencyPullRequests,
  signalGoalDates,
  signalInactivePullRequests,
  signalLockfileAdvisories,
  signalRepoDocs,
  signalSecretsAndSentinel,
  signalStaleDocs,
  signalStaleIssues,
  signalWorkflowFailures,
} from '../scripts/radar.mjs';
import { buildBrief, rankSignals, renderBriefMarkdown, MAX_LINES } from '../scripts/brief.mjs';
import { checkWorkflowText } from '../scripts/check-workflows.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = join(ROOT, RADAR_FIXTURES);
const NOW = '2026-12-21T12:00:00Z';
const REPO = 'shreyas-tech7/TITAN-Runner';
const quiet = { warn() {} };
const testEmail = ['titan-test', 'example.invalid'].join('@');

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Titan Test', GIT_AUTHOR_EMAIL: testEmail, GIT_COMMITTER_NAME: 'Titan Test', GIT_COMMITTER_EMAIL: testEmail } });
}

const fakeKey = ['gh', 'p_'].join('') + 'A1b2C3d4E5f6G7h8I9j0K1l2';

test('radar fixture score reaches at least 18 of 20 with at most 2 false alarms', () => {
  const check = checkRadarFixtures(RADAR_FIXTURES);
  assert.equal(check.score.total, 20);
  assert.ok(check.score.tpCount >= 18, `TP ${check.score.tpCount}`);
  assert.ok(check.score.fpCount <= 2, `FP ${check.score.fpCount}`);
  assert.equal(check.score.pass, true);
  assert.equal(check.score.tpCount, 20);
  assert.equal(check.score.fpCount, 0);
  assert.equal(check.score.fnCount, 0);
  const kinds = new Set(check.expected.expected.map((row) => row.kind));
  assert.ok(kinds.size >= 6, `fixture kinds ${kinds.size}`);
  assert.deepEqual(check.result.refused, ['stranger/unlisted']);
  const expectedKeys = ['evidence', 'fix_hint', 'id', 'kind', 'repo', 'severity', 'subject', 'why'];
  for (const signal of check.result.signals) {
    assert.deepEqual(Object.keys(signal).sort(), expectedKeys);
    assert.ok(signal.severity >= 1 && signal.severity <= 5);
    assert.ok(signal.evidence && Object.keys(signal.evidence).length > 0, signal.id);
  }
  for (let i = 1; i < check.result.signals.length; i += 1) {
    const prev = check.result.signals[i - 1];
    const cur = check.result.signals[i];
    assert.ok(prev.severity > cur.severity || (prev.severity === cur.severity && prev.id < cur.id));
  }
  const gotIds = new Set(check.result.signals.map((s) => s.id));
  assert.equal(gotIds.size, check.result.signals.length, 'ids are deduplicated');
});

test('scoreRadar fails when TP is below 18 or FP is above 2', () => {
  const expected = { expected: [{ id: 'a' }, { id: 'b' }] };
  const low = scoreRadar({ signals: [{ id: 'a' }] }, expected);
  assert.equal(low.pass, false);
  const manyFp = scoreRadar({ signals: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }, expected);
  assert.equal(manyFp.fpCount, 1);
  assert.equal(manyFp.pass, false, 'two expected rows cannot pass the 20 problem bar');
});

test('fixture scan finishes in less than 20 seconds', () => {
  const start = process.hrtime.bigint();
  const result = scanFixtures(FIXTURES, { log: quiet, now: NOW });
  const seconds = Number(process.hrtime.bigint() - start) / 1e9;
  assert.ok(seconds < 20, `fixture scan took ${seconds}s`);
  assert.ok(result.scan_seconds < 20);
});

test('each radar signal is a small pure function with threshold and noise cases', () => {
  assert.equal(signalCiDefault(REPO, { branch: 'main', ci: { default_branch_status: 'success' } }).length, 0);
  assert.equal(signalCiDefault(REPO, { branch: 'main', ci: { default_branch_status: 'failure' } })[0].kind, 'ci-default');
  assert.equal(signalCiDefault(REPO, { branch: 'main', ci: { default_branch_status: 'missing' } })[0].kind, 'ci-default');

  const dep = signalDependencyPullRequests(REPO, { pulls: [{ number: 1, state: 'open', author: { login: 'dependabot[bot]' }, created_at: '2026-12-15T12:00:00Z', checks: 'failure' }] }, NOW);
  assert.equal(dep.length, 1);
  assert.equal(signalDependencyPullRequests(REPO, { pulls: [{ number: 2, state: 'open', author: { login: 'dependabot[bot]' }, labels: ['dependencies'], created_at: '2026-12-20T12:00:00Z', checks: 'failure' }] }, NOW).length, 0);
  assert.equal(signalDependencyPullRequests(REPO, { pulls: [{ number: 3, state: 'open', author: { login: 'dependabot[bot]' }, created_at: '2026-12-15T12:00:00Z', checks: 'success' }] }, NOW).length, 0);

  assert.equal(signalInactivePullRequests(REPO, { pulls: [{ number: 4, state: 'open', review_requested: false, updated_at: '2026-12-13T12:00:00Z' }] }, NOW).length, 1);
  assert.equal(signalInactivePullRequests(REPO, { pulls: [{ number: 5, state: 'open', review_requested: true, updated_at: '2026-12-01T12:00:00Z' }] }, NOW).length, 0);

  const runs = signalWorkflowFailures(REPO, { workflow_runs: [{ workflow: 'CI', conclusion: 'failure', at: '2026-12-21T01:00:00Z' }, { workflow: 'CI', conclusion: 'failure', at: '2026-12-21T02:00:00Z' }, { workflow: 'Green', conclusion: 'success', at: '2026-12-21T03:00:00Z' }] }, NOW);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].id, `workflow-fail:${REPO}:CI`);

  const secretSignals = signalSecretsAndSentinel(REPO, {
    files: {
      'src/a.js': `const value = "${fakeKey}";\n`,
      'docs/example.md': `Example only, not a secret: ${fakeKey}\n`,
      'src/placeholder.js': `const header = "${['Authorization:', 'Bearer', 'OPS_TOKEN'].join(' ')}";\n`,
    },
    sentinel_findings: [
      { rule: 'high-rule', severity: 'High', path: 'src/a.js' },
      { rule: 'low-rule', severity: 'Low', path: 'src/b.js' },
    ],
  });
  assert.equal(secretSignals.filter((s) => s.kind === 'secret').length, 1);
  assert.equal(secretSignals.filter((s) => s.kind === 'sentinel-high').length, 1);
  assert.ok(!JSON.stringify(secretSignals).includes(fakeKey), 'the signal never repeats the secret value');

  const adv = signalLockfileAdvisories(REPO, { lockfiles: { 'package-lock.json': [{ advisory: 'A-1', package: 'pkg', version: '1.0.0', severity: 'High' }], 'clean.lock': [] } });
  assert.equal(adv.length, 1);
  assert.equal(adv[0].severity, 4);

  const graph = {
    nodes: [
      { id: 'doc:old', type: 'doc', title: 'Old', path: 'docs/old.md', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'doc:fresh', type: 'doc', title: 'Fresh', path: 'docs/fresh.md', updated_at: NOW },
    ],
  };
  assert.equal(signalStaleDocs(REPO, graph).length, 1);
  assert.equal(signalGoalDates(REPO, { files: { 'GOAL.md': '## T4: Demo\nTarget date: 2026-12-15\n\n## T6: Later\nDue date: 2027-02-01\n' } }, NOW).length, 1);
  assert.deepEqual(parseGoalDates('## T5: Soon\nDeadline: 2026-12-22\n')[0], { goal_id: 't5', date: '2026-12-22', title: 'T5: Soon' });
  assert.equal(signalStaleIssues(REPO, { issues: [{ number: 1, state: 'closed', updated_at: '2026-12-01T00:00:00Z' }, { number: 2, state: 'open', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', owner_replied_at: '2026-12-20T00:00:00Z' }, { number: 3, state: 'open', updated_at: '2026-12-01T00:00:00Z', owner_replied_at: null }] }, NOW).length, 1);
  assert.equal(signalRepoDocs(REPO, { files: { 'AGENTS.md': 'rules', 'README.md': '## Quick start\n\nnpm test\n' } }).length, 0);
  assert.equal(signalRepoDocs(REPO, { files: { 'README.md': '# Demo\n\nNo run steps.\n' } })[0].evidence.missing.length, 2);
  assert.equal(ageDays(NOW, '2026-12-20T12:00:00Z'), 1);
});

test('radar refuses a repo that is not on the allow list with one log line', () => {
  const logs = [];
  const snapshot = { now: NOW, repos: [{ repo: 'stranger/unlisted', branch: 'main', ci: { default_branch_status: 'failure' }, files: {}, pulls: [], workflow_runs: [], sentinel_findings: [], lockfiles: {}, issues: [] }] };
  const result = scanSnapshot(snapshot, { allow: { repos: [REPO] }, graph: null, now: NOW, log: { warn: (line) => logs.push(line) } });
  assert.deepEqual(result.refused, ['stranger/unlisted']);
  assert.equal(result.signals.length, 0);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /allowlist refused repo not on the list/);
});

test('radar deduplicates by id and sorts by severity then id', () => {
  const rows = dedupeAndSort([
    { id: 'b', severity: 2 },
    { id: 'a', severity: 2 },
    { id: 'c', severity: 4 },
    { id: 'b', severity: 3 },
  ]);
  assert.deepEqual(rows.map((r) => r.id), ['c', 'b', 'a']);
  assert.equal(rows[1].severity, 3);
});

test('brief ranks by severity and deadline closeness, keeps evidence and caps at 40 lines', () => {
  const ranked = rankSignals([
    { id: 'no-deadline', severity: 3, evidence: { a: 1 } },
    { id: 'far', severity: 3, evidence: { deadline: '2026-12-28' } },
    { id: 'near', severity: 3, evidence: { deadline: '2026-12-22' } },
    { id: 'no-evidence', severity: 5, evidence: {} },
  ], NOW);
  assert.deepEqual(ranked.map((r) => r.id), ['near', 'far', 'no-deadline']);

  const radar = scanFixtures(FIXTURES, { log: quiet, now: NOW });
  const graph = readJson(join(FIXTURES, 'context-graph.json'));
  const brief = buildBrief({ radar, graph, now: NOW });
  assert.equal(brief.top.length, 5);
  assert.equal(brief.wait.length, 3);
  assert.equal(brief.scan_seconds, radar.scan_seconds);
  for (const item of [...brief.top, ...brief.wait]) {
    assert.ok(item.repo, item.id);
    assert.ok(item.why, item.id);
    assert.ok(item.next, item.id);
    assert.ok(item.evidence && Object.keys(item.evidence).length > 0, item.id);
  }
  const markdown = renderBriefMarkdown(brief, graph);
  const lines = markdown.trimEnd().split('\n');
  assert.ok(lines.length <= MAX_LINES, `brief has ${lines.length} lines`);
  for (const item of brief.top) {
    assert.ok(markdown.includes(item.subject), item.subject);
    assert.ok(markdown.includes(item.repo), item.repo);
    assert.ok(markdown.includes(item.next), item.next);
    const row = lines.find((line) => line.includes(item.subject));
    assert.ok(row.includes(item.why), 'the top item line holds the why');
    assert.ok(row.includes('Evidence:'), 'every top item shows evidence');
    assert.match(item.next, /^(Run:|Open:)/, item.next);
  }
  for (const item of brief.wait) {
    assert.match(item.next, /^(Run:|Open:|Review )/, item.next);
    const row = lines.find((line) => line.includes(item.subject) && line.includes('Can wait') === false);
    assert.ok(row && row.includes(item.evidence ? 'Evidence:' : ''), 'every wait item shows evidence');
  }
});

test('brief CLI writes data/brief.json and a dated markdown file with --now, --out and --radar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'titan-brief-cli-'));
  try {
    const radar = scanFixtures(FIXTURES, { log: quiet, now: NOW });
    const radarPath = join(dir, 'radar.json');
    writeFileSync(radarPath, JSON.stringify(radar));
    const out = join(dir, 'brief.json');
    const briefDir = join(dir, 'briefs');
    const run = spawnSync(process.execPath, [join(ROOT, 'scripts', 'brief.mjs'), '--build', '--json', '--now', NOW, '--radar', radarPath, '--graph', join(FIXTURES, 'context-graph.json'), '--out', out, '--brief-dir', briefDir], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const brief = JSON.parse(run.stdout);
    assert.equal(brief.date, '2026-12-21');
    assert.ok(existsSync(out));
    const md = join(briefDir, '2026-12-21.md');
    assert.ok(existsSync(md));
    const lines = readFileSync(md, 'utf8').trimEnd().split('\n');
    assert.ok(lines.length <= MAX_LINES, `brief has ${lines.length} lines`);
    assert.ok(brief.top.length === 5 && brief.wait.length === 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('committed brief has real scan seconds, five top items, evidence and at most 40 lines', () => {
  const radar = readJson(join(ROOT, 'data', 'radar.json'));
  const brief = readJson(join(ROOT, 'data', 'brief.json'));
  assert.ok(typeof radar.scan_seconds === 'number' && radar.scan_seconds >= 0);
  assert.equal(brief.scan_seconds, radar.scan_seconds);
  assert.equal(brief.top.length, 5);
  assert.equal(brief.wait.length, 3);
  for (const item of brief.top) {
    assert.ok(item.evidence && Object.keys(item.evidence).length > 0);
    assert.match(item.next, /^(Run:|Open:)/, item.next);
  }
  for (const item of brief.wait) {
    assert.ok(item.evidence && Object.keys(item.evidence).length > 0);
    assert.match(item.next, /^(Run:|Open:|Review )/, item.next);
  }
  const md = readFileSync(join(ROOT, 'docs', 'briefs', '2026-12-21.md'), 'utf8');
  const lines = md.trimEnd().split('\n');
  assert.ok(lines.length <= MAX_LINES, `committed brief has ${lines.length} lines`);
});

test('brief workflow uses cron 12:30 UTC, repo action pins and commits only on schedule', () => {
  const text = readFileSync(join(ROOT, '.github', 'workflows', 'brief.yml'), 'utf8');
  const crons = [...text.matchAll(/^\s*-\s+cron:\s*"([^"]+)"/gm)].map((m) => m[1]);
  assert.deepEqual(crons, ['30 12 * * *']);
  const [minute, hour] = crons[0].split(' ');
  assert.equal(Number(minute), 30);
  assert.equal(Number(hour), 12);
  assert.match(text, /workflow_dispatch/);
  assert.match(text, /actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1/);
  assert.match(text, /actions\/setup-node@820762786026740c76f36085b0efc47a31fe5020/);
  assert.match(text, /if: github\.event_name == 'schedule'/);
  assert.match(text, /scripts\/publish-brief\.mjs/);
  assert.match(text, /timeout-minutes: (\d+)/);
  const timeout = Number(text.match(/timeout-minutes: (\d+)/)[1]);
  assert.ok(timeout <= 45, 'the job must finish before 7:30 AM Chicago after a 6:30 AM start');
  const secrets = [...text.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(secrets)], ['GITHUB_TOKEN']);
  assert.deepEqual(checkWorkflowText(text, 'brief.yml'), []);
});

test('publish-brief exits 0 with no commit when the brief files did not change', () => {
  const dir = mkdtempSync(join(tmpdir(), 'titan-publish-brief-'));
  try {
    git(['init', '-q'], dir);
    mkdirSync(join(dir, 'data'), { recursive: true });
    mkdirSync(join(dir, 'docs', 'briefs'), { recursive: true });
    writeFileSync(join(dir, 'data', 'brief.json'), '{"contract":"1"}\n');
    writeFileSync(join(dir, 'docs', 'briefs', '2026-12-21.md'), '# Brief\n');
    git(['add', 'data/brief.json', 'docs/briefs/2026-12-21.md'], dir);
    git(['commit', '-q', '-m', 'seed'], dir);
    const before = git(['rev-list', '--count', 'HEAD'], dir).trim();
    const run = spawnSync(process.execPath, [join(ROOT, 'scripts', 'publish-brief.mjs'), '--message', 'chore(brief): test'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /nothing to commit/);
    assert.equal(git(['rev-list', '--count', 'HEAD'], dir).trim(), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('feature map radar row reads works and names the test', () => {
  const map = readFileSync(join(ROOT, 'docs', 'FEATURE-MAP.md'), 'utf8');
  assert.match(map, /\| works \| Radar scan \|/);
  assert.ok(map.includes('test/radar-brief.test.js'));
});
