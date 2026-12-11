// The tick sweep of the approvals queue: a pending call that waited too long expires, and an
// approved call whose run never finished moves to failed. Both lose their input.
import test from 'node:test';
import assert from 'node:assert/strict';
import { expireApprovals, APPROVAL_RUN_MINUTES } from '../src/connectors/broker.js';
import { FakeWorld } from './helpers/world.mjs';

const iso = (ms) => new Date(ms).toISOString();

async function insert(env, { id, status, createdAt, expiresAt, decidedAt = null }) {
  await env.DB.prepare(
    `INSERT INTO approvals (id, connection_id, connector_id, action_id, risk, data_class, summary, input_json, requested_by, status, created_at, expires_at, decided_at)
     VALUES (?, 'conn_1', 'slack_webhook', 'send', 'write', 'public', 'Send a message', '{"text":"hello"}', 'mcp:test', ?, ?, ?, ?)`,
  ).bind(id, status, createdAt, expiresAt, decidedAt).run();
}

const row = (env, id) => env.DB.prepare('SELECT status, input_json, error FROM approvals WHERE id = ?').bind(id).first();

test('the sweep expires an old pending call, fails an approved call that never finished, and leaves the rest', async (t) => {
  const env = new FakeWorld().install(t).env();
  const now = Date.parse('2026-12-02T12:00:00.000Z');
  const hour = 3_600_000;
  await insert(env, { id: 'old_pending', status: 'pending', createdAt: iso(now - 30 * hour), expiresAt: iso(now - hour) });
  await insert(env, { id: 'new_pending', status: 'pending', createdAt: iso(now - hour), expiresAt: iso(now + hour) });
  await insert(env, { id: 'stuck_run', status: 'approved', createdAt: iso(now - 2 * hour), expiresAt: iso(now + hour), decidedAt: iso(now - (APPROVAL_RUN_MINUTES + 1) * 60_000) });
  await insert(env, { id: 'live_run', status: 'approved', createdAt: iso(now - hour), expiresAt: iso(now + hour), decidedAt: iso(now - 60_000) });

  const out = await expireApprovals(env, new Date(now));
  assert.deepEqual(out, { expired: 1, interrupted: 1 });

  assert.deepEqual({ ...(await row(env, 'old_pending')) }, { status: 'expired', input_json: '{}', error: null });
  assert.deepEqual({ ...(await row(env, 'stuck_run')) }, { status: 'failed', input_json: '{}', error: 'interrupted' });
  assert.equal((await row(env, 'new_pending')).status, 'pending');
  const live = await row(env, 'live_run');
  assert.equal(live.status, 'approved', 'a run that started a minute ago is still running');
  assert.notEqual(live.input_json, '{}');
});
