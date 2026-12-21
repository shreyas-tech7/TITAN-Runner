import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSwitchOn, WRITE_SWITCHES } from '../src/security/switches.js';
import {
  ALLOW_LIST, loadAllowList, isRepoAllowed, isSenderAllowed, isLabelAllowed, isTargetAllowed,
  guardTarget, authorizeIssueTask,
} from '../src/security/allowlist.js';
import { authorizationContextFrom } from '../src/security/authorization.js';
import { syncIssuesIntoTasks } from '../src/issueSync.js';
import { runPulse } from '../src/engine/pulse.js';
import { FakeGitHub } from '../src/fakes/fakeGitHub.js';
import { isDenylisted } from '../src/denylist.js';
import { checkGitPush } from '../src/reviewer/githubGatePolicy.js';
import { SECRET_PATTERNS } from '../src/lib/redact.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OWNER = 'shreyas-tech7';
const REPO = 'shreyas-tech7/TITAN-Runner';

function issue(number, overrides = {}) {
  return {
    number,
    title: `Task ${number}`,
    body: `Do thing ${number}.`,
    html_url: `https://github.com/${REPO}/issues/${number}`,
    created_at: '2026-12-21T00:00:00.000Z',
    updated_at: '2026-12-21T00:00:00.000Z',
    labels: [{ name: 'titan-task' }],
    user: { login: OWNER },
    author_association: 'OWNER',
    ...overrides,
  };
}

const authz = authorizationContextFrom({ repository: REPO, taskAuthors: [], trustCollaborators: false });

/* -------------------------------------------------------------------------- */
/* Default-off switches                                                        */
/* -------------------------------------------------------------------------- */

test('pulse writes are off by default and work only when TITAN_ENABLE_PULSE_WRITES is on', async () => {
  assert.equal(isSwitchOn({}, 'pulseWrites'), false);
  assert.equal(isSwitchOn({ [WRITE_SWITCHES.pulseWrites]: '1' }, 'pulseWrites'), true);
  const workflow = readFileSync(join(ROOT, '.github/workflows/titan-pulse.yml'), 'utf8');
  assert.match(workflow, /TITAN_ENABLE_PULSE_WRITES/);
  assert.match(workflow, /if: vars\.TITAN_ENABLE_PULSE_WRITES == '1'/);

  const prior = process.env.TITAN_ENABLE_PULSE_WRITES;
  delete process.env.TITAN_ENABLE_PULSE_WRITES;
  const stateDir = mkdtempSync(join(tmpdir(), 'titan-t1-pulse-'));
  try {
    const github = new FakeGitHub({ fixture: { issues: [] }, repository: REPO });
    const off = await runPulse({ stateDir, github, manualTask: '', pulseId: 't1-off', now: () => new Date('2026-12-21T00:00:00Z') });
    assert.equal(off.dryRun, true);
    assert.equal(github.counts().commentOnIssue ?? 0, 0);
    process.env.TITAN_ENABLE_PULSE_WRITES = '1';
    const on = await runPulse({ stateDir, github, manualTask: '', pulseId: 't1-on', now: () => new Date('2026-12-21T00:01:00Z') });
    assert.equal(on.dryRun, false);
  } finally {
    if (prior === undefined) delete process.env.TITAN_ENABLE_PULSE_WRITES;
    else process.env.TITAN_ENABLE_PULSE_WRITES = prior;
    rmSync(stateDir, { recursive: true, force: true });
  }
});

test('deploy is off by default in both deploy workflows', () => {
  assert.equal(isSwitchOn({}, 'deploy'), false);
  assert.equal(isSwitchOn({ TITAN_ENABLE_DEPLOY: '1' }, 'deploy'), true);
  for (const file of ['worker-deploy.yml', 'pages-deploy.yml']) {
    const text = readFileSync(join(ROOT, '.github/workflows', file), 'utf8');
    assert.match(text, /if: vars\.TITAN_ENABLE_DEPLOY == '1'/, file);
  }
  const workerDeploy = readFileSync(join(ROOT, '.github/workflows/worker-deploy.yml'), 'utf8');
  for (const name of ['TITAN_ENABLE_NOTIFY', 'TITAN_ENABLE_WORKER_DISPATCH', 'TITAN_ENABLE_WORKER_MIRROR']) {
    assert.ok(workerDeploy.includes(name), `${name} is passed to the Worker as a variable`);
  }
});

/* -------------------------------------------------------------------------- */
/* Allow list                                                                  */
/* -------------------------------------------------------------------------- */

test('allow list loads one file with repos, labels, senders and targets', () => {
  const allow = loadAllowList();
  assert.deepEqual([allow.repos, allow.labels, allow.senders, allow.targets].map((x) => Array.isArray(x) && x.length > 0), [true, true, true, true]);
  assert.equal(isRepoAllowed(allow, REPO), true);
  assert.equal(isSenderAllowed(allow, OWNER), true);
  assert.equal(isLabelAllowed(allow, 'titan-task'), true);
  assert.equal(isTargetAllowed(allow, `https://api.github.com/repos/${REPO}`), true);
});

test('a repo not on the allow list is refused with one log line and a repo on the list is allowed', () => {
  const lines = [];
  const log = { warn: (line) => lines.push(line) };
  assert.equal(guardTarget('repo', 'stranger/other-repo', ALLOW_LIST, log), false);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /allowlist refused repo/);
  assert.equal(guardTarget('repo', REPO, ALLOW_LIST, log), true);
  assert.equal(lines.length, 1);
});

test('intake refuses an issue from a repo not on the allow list and accepts one on the list', async () => {
  const refusedState = { tasks: [] };
  const refused = await syncIssuesIntoTasks(refusedState, {
    allow: ALLOW_LIST,
    authz,
    listIssues: async () => [issue(1, { html_url: 'https://github.com/stranger/other-repo/issues/1', repository_url: 'https://api.github.com/repos/stranger/other-repo' })],
  });
  assert.equal(refused.added, 0);
  assert.equal(refused.ignored, 1);
  assert.equal(refusedState.tasks.length, 0);

  const allowedState = { tasks: [] };
  const allowed = await syncIssuesIntoTasks(allowedState, {
    allow: ALLOW_LIST,
    authz,
    listIssues: async () => [issue(2)],
  });
  assert.equal(allowed.added, 1);
  assert.equal(allowedState.tasks.length, 1);
});

/* -------------------------------------------------------------------------- */
/* Owner and label check                                                       */
/* -------------------------------------------------------------------------- */

test('owner check: a stranger issue does not count', async () => {
  const state = { tasks: [] };
  const result = await syncIssuesIntoTasks(state, {
    allow: ALLOW_LIST,
    authz,
    listIssues: async () => [issue(3, { user: { login: 'stranger' }, author_association: 'NONE' })],
  });
  assert.equal(result.added, 0);
  assert.equal(result.ignored, 1);
});

test('owner check: a wrong label does not count', async () => {
  const state = { tasks: [] };
  const result = await syncIssuesIntoTasks(state, {
    allow: ALLOW_LIST,
    authz,
    listIssues: async () => [issue(4, { labels: [{ name: 'help-wanted' }] })],
  });
  assert.equal(result.added, 0);
  assert.equal(result.ignored, 1);
  assert.equal(authorizeIssueTask(issue(4, { labels: [{ name: 'help-wanted' }] }), authz, ALLOW_LIST).ok, false);
});

test('owner check: the owner account with a label on the allow list counts', async () => {
  const state = { tasks: [] };
  const result = await syncIssuesIntoTasks(state, {
    allow: ALLOW_LIST,
    authz,
    listIssues: async () => [issue(5)],
  });
  assert.equal(result.added, 1);
  assert.equal(state.tasks[0].author, OWNER);
  assert.equal(authorizeIssueTask(issue(5), authz, ALLOW_LIST).ok, true);
});

/* -------------------------------------------------------------------------- */
/* Deny list paths                                                             */
/* -------------------------------------------------------------------------- */

const DENIED_PATHS = [
  '.github/workflows/judge.yml',
  'worker/wrangler.toml',
  'worker/src/callback.js',
  'config/allow.json',
];

for (const path of DENIED_PATHS) {
  test(`deny list: ${path} is refused`, () => {
    assert.equal(isDenylisted(path), true, path);
  });
}

test('deny list: a push to a branch other than the run branch is refused', () => {
  const runBranch = 't1/safety-wall';
  assert.equal(checkGitPush(['origin', `HEAD:${runBranch}`], { currentRef: runBranch }).ok, true);
  const other = checkGitPush(['origin', 'HEAD:other-branch'], { currentRef: runBranch });
  assert.equal(other.ok, false);
  assert.match(other.reason, /not allowed/);
});

/* -------------------------------------------------------------------------- */
/* Secrets: read the changed files                                             */
/* -------------------------------------------------------------------------- */

const GENERIC_RUNS = 2;
const STRICT_SECRET_PATTERNS = SECRET_PATTERNS.slice(0, SECRET_PATTERNS.length - GENERIC_RUNS);

function findKeyShape(text) {
  for (const pattern of STRICT_SECRET_PATTERNS) {
    const copy = new RegExp(pattern.source, pattern.flags);
    if (copy.test(text)) return pattern.source;
  }
  return null;
}

function changedFiles() {
  const base = process.env.TITAN_BASE_REF || 'origin/main';
  const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  let files = [];
  try {
    files = git(['diff', '--name-only', base]);
  } catch {
    try {
      files = git(['diff', '--name-only', 'HEAD~1']);
    } catch {
      files = [];
    }
  }
  files.push(...git(['ls-files', '--others', '--exclude-standard']));
  return [...new Set(files)].filter((f) => existsSync(join(ROOT, f)));
}

test('secrets: no changed file holds a key-shaped string', () => {
  const fakeKey = ['gsk', 'a'.repeat(24)].join('_');
  assert.ok(findKeyShape(`value=${fakeKey}`), 'the scanner must catch a key-shaped string');
  const hits = [];
  for (const file of changedFiles()) {
    if (/^(?:package-lock\.json|src\/lib\/redact\.js|scripts\/check-secrets-in-(?:diff|state)\.mjs)$/.test(file)) continue;
    const text = readFileSync(join(ROOT, file), 'utf8');
    const hit = findKeyShape(text);
    if (hit) hits.push(`${file}: ${hit}`);
  }
  assert.deepEqual(hits, []);
});
