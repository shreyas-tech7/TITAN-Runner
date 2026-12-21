import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildContextGraph,
  checkContextGraph,
  resolveAllowedRepos,
} from '../scripts/context-graph.mjs';
import { queryAbout, queryNeighbors, queryStale } from '../scripts/context-query.mjs';
import { loadAllowList } from '../src/security/allowlist.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'shreyas-tech7/TITAN-Runner';

function touch(path, iso) {
  const date = new Date(iso);
  utimesSync(path, date, date);
}

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'titan-context-graph-'));
  mkdirSync(join(dir, 'config'), { recursive: true });
  mkdirSync(join(dir, 'docs'), { recursive: true });
  writeFileSync(
    join(dir, 'config', 'allow.json'),
    JSON.stringify({
      repos: [REPO],
      labels: ['titan-task'],
      senders: ['shreyas-tech7'],
      targets: [`github.com/${REPO}`, `api.github.com/repos/${REPO}`],
    }),
  );
  writeFileSync(
    join(dir, 'DECISIONS.md'),
    `# DECISIONS.md\n\n## D-001: Old choice\n- Date: 2026-01-01\n- Status: Replaced by D-002\n- Decision: Use the old map.\n\n## D-002: New choice\n- Date: 2026-02-01\n- Status: Accepted\n- Decision: Use the new graph.\n\n## Build log\n\n| Date | Milestone | Decision | Why |\n| --- | --- | --- | --- |\n| 2026-12-21 | T2 | Build the graph. | It joins docs. |\n`,
  );
  writeFileSync(
    join(dir, 'GOAL.md'),
    `# GOAL.md\n\n## T2: Context graph\n\nGoal number: T2\n\nGoal: Link the docs and the graph.\n`,
  );
  writeFileSync(
    join(dir, 'docs', 'alpha.md'),
    `# Alpha doc\n\nThis doc depends on docs/beta.md and mentions D-001.\n\nClient: Example Client\n`,
  );
  writeFileSync(join(dir, 'docs', 'beta.md'), `# Beta doc\n\nBeta text for query.\n\nThe second paragraph has a nebula marker.\n`);
  writeFileSync(join(dir, 'docs', 'FEATURE-MAP.md'), `# Feature map\n\nAlpha doc is listed.\n`);
  for (const rel of ['DECISIONS.md', 'GOAL.md', 'docs/alpha.md', 'docs/beta.md', 'docs/FEATURE-MAP.md']) {
    touch(join(dir, rel), '2026-01-10T00:00:00.000Z');
  }
  return dir;
}

function fakeClientName() {
  return ['Example', 'Client'].join(' ');
}

function fakeClient() {
  const token = ['gsk', 'a'.repeat(24)].join('_');
  const email = ['person', 'example.invalid'].join('@');
  const phone = ['(312)', '555', '0199'].join(' ');
  const clientName = fakeClientName();
  return {
    clientName,
    token,
    email,
    phone,
    client: {
      listOpenIssues: async () => [
        {
          number: 10,
          title: `Client: ${fakeClientName()} issue with ${email} and ${phone} and ${token}`,
          body: 'Blocks #11\nDepends on #12',
          updated_at: '2026-03-01T00:00:00.000Z',
        },
        { number: 11, title: 'Second issue', body: '', updated_at: '2026-02-01T00:00:00.000Z' },
        { number: 12, title: 'Third issue', body: '', updated_at: '2026-01-15T00:00:00.000Z' },
      ],
      listOpenPulls: async () => [
        { number: 20, title: 'Graph PR', body: 'Mentions docs/alpha.md', updated_at: '2026-03-02T00:00:00.000Z' },
      ],
    },
  };
}

async function buildFixture(dir, now = '2026-12-21T00:00:00.000Z') {
  const fake = fakeClient();
  const allow = loadAllowList(join(dir, 'config', 'allow.json'));
  const graph = await buildContextGraph({
    root: dir,
    allow,
    token: 'test-token',
    makeClient: () => fake.client,
    includeGitHub: true,
    now: () => new Date(now),
  });
  return { graph, fake, allow };
}

test('context graph: build has all node and edge types, sorted lists and a sorted node id hash', async () => {
  const dir = makeFixture();
  try {
    const { graph, fake } = await buildFixture(dir);
    assert.equal(graph.contract, '1');
    assert.equal(graph.built_at, '2026-12-21T00:00:00.000Z');
    for (const type of ['repo', 'issue', 'pr', 'doc', 'decision', 'goal', 'project']) {
      assert.ok(graph.nodes.some((n) => n.type === type), `node type ${type}`);
    }
    for (const type of ['mentions', 'depends_on', 'blocks', 'decided_by', 'belongs_to', 'supersedes']) {
      assert.ok(graph.edges.some((e) => e.type === type), `edge type ${type}`);
    }
    const ids = graph.nodes.map((n) => n.id);
    assert.deepEqual(ids, [...ids].sort(), 'nodes are sorted by id');
    const edgeKeys = graph.edges.map((e) => `${e.from}|${e.to}|${e.type}`);
    assert.deepEqual(edgeKeys, [...edgeKeys].sort(), 'edges are sorted');
    assert.deepEqual(graph.sources, [...graph.sources].sort(), 'sources are sorted');
    const expected = createHash('sha256').update([...ids].sort().join('\n')).digest('hex');
    assert.equal(graph.sha256, expected, 'sha256 is over the sorted node ids only');
    assert.ok(graph.sources.includes(`github:${REPO}:issues`));
    assert.ok(graph.sources.includes(`github:${REPO}:pulls`));

    const text = JSON.stringify(graph);
    assert.equal(text.includes(fake.email), false, 'no email in the graph');
    assert.equal(text.includes(fake.phone), false, 'no phone in the graph');
    assert.equal(text.includes(fake.token), false, 'no token in the graph');
    assert.equal(text.includes('Example Client'), false, 'no client name in the graph');
    assert.ok(text.includes('[REDACTED]'));

    const about = queryAbout(graph, 'Beta text');
    assert.deepEqual(about.map((n) => n.id), ['doc:docs/beta.md']);
    const aboutLater = queryAbout(graph, 'nebula marker');
    assert.deepEqual(aboutLater.map((n) => n.id), ['doc:docs/beta.md'], 'a phrase in the doc body is found');
    const neighbors = queryNeighbors(graph, 'goal:t2');
    assert.ok(neighbors.some((r) => r.edge_type === 'belongs_to' && r.neighbor === `repo:${REPO}`));
    assert.ok(neighbors.some((r) => r.edge_type === 'decided_by'));
    const stale = queryStale(graph);
    assert.ok(stale.some((n) => n.id === 'doc:docs/alpha.md'));
    assert.ok(stale.some((n) => n.id === 'doc:docs/beta.md'));
    assert.ok(stale.every((n) => n.type === 'doc' || n.type === 'decision'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('context graph: two builds on the same inputs give the same node ids and sha256', async () => {
  const dir = makeFixture();
  try {
    const first = await buildFixture(dir, '2026-12-21T00:00:00.000Z');
    const second = await buildFixture(dir, '2026-12-22T06:30:00.000Z');
    assert.notEqual(first.graph.built_at, second.graph.built_at);
    assert.deepEqual(first.graph.nodes.map((n) => n.id), second.graph.nodes.map((n) => n.id));
    assert.equal(first.graph.sha256, second.graph.sha256);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('context graph: a repo off the allow list is refused and no client is made', async () => {
  const dir = makeFixture();
  try {
    const allow = loadAllowList(join(dir, 'config', 'allow.json'));
    const lines = [];
    const log = { warn: (line) => lines.push(line) };
    assert.throws(() => resolveAllowedRepos(['stranger/other-repo'], allow, log), /not on the allow list/);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /allowlist refused repo/);

    let called = false;
    await assert.rejects(
      () =>
        buildContextGraph({
          root: dir,
          allow,
          repos: ['stranger/other-repo'],
          token: 'test-token',
          includeGitHub: true,
          makeClient: () => {
            called = true;
            return fakeClient().client;
          },
          log,
        }),
      /not on the allow list/,
    );
    assert.equal(called, false, 'the GitHub client is never made for an off-list repo');
    const allowed = await buildFixture(dir);
    assert.ok(allowed.graph.nodes.some((n) => n.id === `repo:${REPO}`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('context graph: --check passes on a fresh file and fails on an old file or a hash mismatch', async () => {
  const dir = makeFixture();
  try {
    const out = join(dir, 'data', 'context-graph.json');
    const env = { ...process.env, GITHUB_TOKEN: '' };
    const build = spawnSync(process.execPath, [join(ROOT, 'scripts', 'context-graph.mjs'), '--build', '--root', dir, '--out', out], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
    });
    assert.equal(build.status, 0, `${build.stdout}\n${build.stderr}`);
    assert.match(build.stdout, /context-graph: \d+ nodes, \d+ edges, sha256 [0-9a-f]{64}/);

    const fresh = await checkContextGraph({ root: dir, out });
    assert.equal(fresh.ok, true, fresh.reason);

    touch(out, '2020-01-01T00:00:00.000Z');
    const old = await checkContextGraph({ root: dir, out });
    assert.equal(old.ok, false);
    assert.match(old.reason, /older than the newest input/);

    const graph = JSON.parse(readFileSync(out, 'utf8'));
    graph.sha256 = '0'.repeat(64);
    writeFileSync(out, `${JSON.stringify(graph, null, 2)}\n`);
    const bad = spawnSync(process.execPath, [join(ROOT, 'scripts', 'context-graph.mjs'), '--check', '--root', dir, '--out', out], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
    });
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /stale/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('context queries print plain text and JSON from a small fixture graph', async () => {
  const dir = makeFixture();
  try {
    const { graph } = await buildFixture(dir);
    const file = join(dir, 'graph.json');
    writeFileSync(file, JSON.stringify(graph));
    const script = join(ROOT, 'scripts', 'context-query.mjs');
    const run = (args) => spawnSync(process.execPath, [script, ...args, '--file', file], { cwd: ROOT, encoding: 'utf8' });

    const aboutPlain = run(['--about', 'Beta text']);
    assert.equal(aboutPlain.status, 0, aboutPlain.stderr);
    assert.match(aboutPlain.stdout, /doc:docs\/beta\.md/);
    const aboutJson = run(['--about', 'Beta text', '--json']);
    assert.equal(aboutJson.status, 0, aboutJson.stderr);
    assert.deepEqual(JSON.parse(aboutJson.stdout).results.map((n) => n.id), ['doc:docs/beta.md']);

    const neighborsPlain = run(['--neighbors', 'goal:t2']);
    assert.equal(neighborsPlain.status, 0, neighborsPlain.stderr);
    assert.match(neighborsPlain.stdout, /belongs_to/);
    const neighborsJson = run(['--neighbors', 'goal:t2', '--json']);
    assert.equal(neighborsJson.status, 0, neighborsJson.stderr);
    assert.equal(JSON.parse(neighborsJson.stdout).query, 'neighbors');

    const stalePlain = run(['--stale']);
    assert.equal(stalePlain.status, 0, stalePlain.stderr);
    assert.match(stalePlain.stdout, /doc:docs\/alpha\.md/);
    const staleJson = run(['--stale', '--json']);
    assert.equal(staleJson.status, 0, staleJson.stderr);
    assert.ok(JSON.parse(staleJson.stdout).results.some((n) => n.id === 'doc:docs/beta.md'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
