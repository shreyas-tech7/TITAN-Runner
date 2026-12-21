import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, captureConsole } from './helpers/world.mjs';
import { switchOn } from '../src/lib/switches.js';
import { isAllowedIssue, isAllowedWorkerRepo } from '../src/lib/allow.js';
import { mirrorGithubIssues, dispatchQueuedTasks } from '../src/tasks.js';
import { routeEvents } from '../src/connectors/notifyRouter.js';
import { emitEvent } from '../src/notify.js';
import { githubClient } from '../src/lib/github.js';
import { handleStartPing } from '../src/callback.js';
import { handleTestKey } from '../src/keys.js';
import { dispatchQueuedVms } from '../src/legacy.js';

const OWNER = 'shreyas-tech7';

function issue(number, extra = {}) {
  return {
    number,
    title: `Task ${number}`,
    body: 'Do a small thing.',
    user: { login: OWNER, type: 'User' },
    labels: [{ name: 'titan-task' }],
    ...extra,
  };
}

test('worker switches are off by default', () => {
  for (const name of ['TITAN_ENABLE_WORKER_DISPATCH', 'TITAN_ENABLE_WORKER_MIRROR', 'TITAN_ENABLE_NOTIFY']) {
    assert.equal(switchOn({}, name), false, name);
    assert.equal(switchOn({ [name]: '1' }, name), true, name);
  }
});

test('worker dispatch is off by default: every dispatch path refuses and no workflow starts', async (t) => {
  const world = new FakeWorld().install(t);
  const env = world.env({ TITAN_ENABLE_WORKER_DISPATCH: '' });
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO subagents (id, task_type, brief, status, source, queued_at) VALUES (?, 'auto', 'brief', 'queued', 'dashboard', ?)")
    .bind(id, new Date().toISOString()).run();
  const out = await dispatchQueuedTasks(env);
  assert.equal(out.dispatched, 0);
  assert.equal(out.disabled, true);
  const row = await env.DB.prepare('SELECT status FROM subagents WHERE id = ?').bind(id).first();
  assert.equal(row.status, 'queued');

  await assert.rejects(() => githubClient(env).dispatch('spawn-subagent', { id }), /Workflow dispatch is off/);
  const ping = await handleStartPing({ env, requestId: 't1-ping' });
  assert.equal(ping.status, 502);
  const selftest = await handleTestKey({ env, requestId: 't1-key' }, 'groq');
  assert.equal(selftest.status, 502);
  const vmId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO vms (id, brief, status, provider, vcpu, ram_mb, created_at) VALUES (?, 'vm brief', 'requested', 'railway', 1, 512, ?)")
    .bind(vmId, new Date().toISOString()).run();
  await dispatchQueuedVms(env);
  const vm = await env.DB.prepare('SELECT status FROM vms WHERE id = ?').bind(vmId).first();
  assert.equal(vm.status, 'requested');
  assert.equal(world.github.dispatches.length, 0);
  assert.equal(world.trail().filter((line) => line.endsWith('POST /dispatches')).length, 0);
});

test('worker issue mirror is off by default', async (t) => {
  const world = new FakeWorld().install(t);
  const env = world.env({ TITAN_ENABLE_WORKER_MIRROR: '' });
  world.github.issues = [issue(1)];
  const out = await mirrorGithubIssues(env);
  assert.equal(out.mirrored, 0);
  assert.equal(out.disabled, true);
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM subagents').first();
  assert.equal(row.n, 0);
});

test('worker notifications are off by default: no event goes out and each tick logs one line', async (t) => {
  const world = new FakeWorld().install(t);
  const env = world.env({ TITAN_ENABLE_NOTIFY: '' });
  const logs = captureConsole(t);
  await emitEvent(env, { type: 'task.failed', severity: 'warn', title: 'Task failed' });
  const out = await routeEvents(env, new Date());
  assert.equal(out.sent, 0);
  assert.equal(out.disabled, true);
  const event = await env.DB.prepare('SELECT routed FROM events LIMIT 1').first();
  assert.equal(event.routed, 0);
  assert.equal(logs().split('\n').filter((line) => line.includes('notifications are off')).length, 1);
});

test('worker allow list: repo not on the list is refused with one log line', async (t) => {
  const world = new FakeWorld().install(t);
  const logs = captureConsole(t);
  const env = world.env({ GITHUB_OWNER: 'stranger', GITHUB_REPO: 'other-repo' });
  assert.equal(isAllowedWorkerRepo(env), false);
  const out = await mirrorGithubIssues(env);
  assert.equal(out.refused, true);
  assert.equal(world.trail().filter((line) => line.startsWith('api.github.com')).length, 0);
  assert.equal(logs().split('\n').filter((line) => line.includes('allowlist refused repo')).length, 1);
});

test('worker owner check: stranger, wrong label and correct issue', async (t) => {
  const world = new FakeWorld().install(t);
  const env = world.env();
  assert.equal(isAllowedIssue(issue(1, { user: { login: 'stranger', type: 'User' } }), env), false);
  assert.equal(isAllowedIssue(issue(2, { labels: [{ name: 'help-wanted' }] }), env), false);
  assert.equal(isAllowedIssue(issue(3), env), true);

  world.github.issues = [
    issue(1, { user: { login: 'stranger', type: 'User' } }),
    issue(2, { labels: [{ name: 'help-wanted' }] }),
    issue(3),
  ];
  const out = await mirrorGithubIssues(env);
  assert.equal(out.mirrored, 1);
  const rows = await env.DB.prepare('SELECT id FROM subagents').all();
  assert.deepEqual(rows.results.map((r) => r.id), ['gh-issue-3']);
});
