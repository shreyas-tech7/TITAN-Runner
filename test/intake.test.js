import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAllowList } from '../src/security/allowlist.js';
import { isSwitchOn } from '../src/security/switches.js';
import {
  buildQueue,
  evaluateIssue,
  hasPrivateData,
  isValidIsoDate,
  loadIntakeAllow,
  mergeQueueItems,
  parseTaskBody,
  processInput,
  queueSha256,
  readQueueFile,
  sortQueue,
} from '../scripts/intake.mjs';
import { runIntakeFetch, fetchIssues, TASK_INTAKE_SWITCH } from '../scripts/intake-fetch.mjs';
import { runIntakeCheck } from '../scripts/check-intake.mjs';
import { buildBrief, renderBriefMarkdown, MAX_LINES, QUEUE_WINDOW_DAYS } from '../scripts/brief.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = join(ROOT, 'test', 'fixtures', 'intake');
const REPO = 'shreyas-tech7/TITAN-Runner';
const OWNER = 'shreyas-tech7';
const testEmail = ['titan-intake-test', 'example.invalid'].join('@');
const fakeToken = ['gh', 'p_'].join('') + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const allow = loadAllowList(join(ROOT, 'config', 'allow.json'));
const intakeAllow = loadIntakeAllow(join(ROOT, 'config', 'intake-allow.json'));

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function makeIssue(overrides = {}) {
  return {
    number: 9100,
    title: 'Sample intake task',
    body: 'repo: shreyas-tech7/TITAN-Runner\ngoal: Ship the intake parser.\ndone when:\n- The check passes.\ndeadline: 2026-12-24\n',
    state: 'open',
    labels: [{ name: 'buffy:task' }],
    user: { login: OWNER },
    created_at: '2026-12-21T09:00:00Z',
    ...overrides,
  };
}

function runNode(script, args = [], env = {}) {
  const fullEnv = { ...process.env, ...env };
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete fullEnv[key];
  return spawnSync(process.execPath, [join(ROOT, script), ...args], { cwd: ROOT, encoding: 'utf8', env: fullEnv });
}

test('intake fixtures score 12 of 12, ignore 2 of 2 and leak no private value', () => {
  const check = runIntakeCheck(FIXTURES, { root: ROOT });
  assert.equal(check.total, 12);
  assert.equal(check.matched, 12);
  assert.equal(check.ignoredRows.length, 2);
  assert.equal(check.ignoredMatched, 2);
  assert.equal(check.leaks.length, 0);
  assert.equal(check.pass, true);
  const states = check.rows.map((row) => row.actual_state);
  assert.equal(states.filter((state) => state === 'queued').length, 6);
  assert.equal(states.filter((state) => state === 'refused').length, 6);
  const reasons = new Set(check.rows.filter((row) => row.actual_state === 'refused').map((row) => row.actual_reason));
  assert.deepEqual([...reasons].sort(), ['no_buffy_label', 'no_done_when', 'no_goal', 'no_owner_author', 'private_data', 'repo_not_allowed']);
});

test('accepted issue gives one queue item with the required fields and parsed body', () => {
  const payload = readJson(join(FIXTURES, 'case01_accept_min.json'));
  const result = processInput(payload, { allow, intakeAllow });
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.deepEqual(Object.keys(item).sort(), ['created_at', 'deadline', 'done_when', 'goal', 'id', 'issue_number', 'repo', 'state', 'title']);
  assert.equal(item.id, `${REPO}#9001`);
  assert.equal(item.state, 'queued');
  assert.equal(item.repo, REPO);
  assert.equal(item.goal, 'Update the dashboard guide to match the current panels.');
  assert.deepEqual(item.done_when, ['The guide names the Today panel.', 'The doc check passes.']);
  assert.equal(item.deadline, '2026-12-24');
  assert.equal(item.created_at, '2026-12-21T09:00:00Z');
});

test('each refusal path gives its exact reason and private body text is stripped', () => {
  const expected = readJson(join(FIXTURES, 'expected.json'));
  for (const row of expected.cases.filter((item) => item.expected_state === 'refused')) {
    const payload = readJson(join(FIXTURES, row.file));
    const item = processInput(payload, { allow, intakeAllow }).items[0];
    assert.equal(item.state, 'refused', row.case);
    assert.equal(item.refuse_reason, row.expected_reason, row.case);
  }
  const privatePayload = readJson(join(FIXTURES, 'case12_refuse_private.json'));
  const privateItem = processInput(privatePayload, { allow, intakeAllow }).items[0];
  assert.equal(privateItem.refuse_reason, 'private_data');
  assert.equal(privateItem.goal, '');
  assert.deepEqual(privateItem.done_when, []);
  assert.equal(privateItem.deadline, null);
  assert.equal(JSON.stringify(privateItem).includes(expected.cases.find((row) => row.file === 'case12_refuse_private.json').private_forbidden[0]), false);
});

test('private data scan catches an email address, a phone number and a token-like string', () => {
  assert.equal(hasPrivateData(`Write to ${testEmail} now.`), true);
  assert.equal(hasPrivateData('Call me on 555 123 4567 today.'), true);
  assert.equal(hasPrivateData(`Use ${fakeToken} in the header.`), true);
  assert.equal(hasPrivateData('Update the guide and run the doc check.'), false);
  const body = `repo: ${REPO}\ngoal: Contact ${testEmail}.\ndone when:\n- A line holds ${fakeToken}.\n`;
  const item = evaluateIssue({ issue: makeIssue({ body }), action: null, changes: null }, { allow, intakeAllow });
  assert.equal(item.state, 'refused');
  assert.equal(item.refuse_reason, 'private_data');
  assert.equal(item.goal, '');
  assert.deepEqual(item.done_when, []);
});

test('body parser reads one paragraph goal, multiple done when lines and an optional ISO deadline', () => {
  const parsed = parseTaskBody('repo: `shreyas-tech7/TITAN-Runner`\r\ngoal: First line of the goal\r\nsecond line.\r\ndone when:\r\n- One check.\r\n2. Two check.\r\ndeadline: 2026-12-31\r\n');
  assert.equal(parsed.repo, REPO);
  assert.equal(parsed.goal, 'First line of the goal second line.');
  assert.deepEqual(parsed.done_when, ['One check.', 'Two check.']);
  assert.equal(parsed.deadline, '2026-12-31');
  const none = parseTaskBody(`repo: ${REPO}\ngoal: Ship it.\ndone when:\n- One check.\ndeadline: not-a-date\n`);
  assert.equal(none.deadline, null);
  assert.equal(isValidIsoDate('2026-12-31'), true);
  assert.equal(isValidIsoDate('2028-02-29'), true);
  assert.equal(isValidIsoDate('2026-02-31'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  const impossible = parseTaskBody(`repo: ${REPO}\ngoal: Ship it.\ndone when:\n- One check.\ndeadline: 2026-02-31\n`);
  assert.equal(impossible.deadline, null);
});

test('private data in a repo line or title never leaks into an item or CLI output', () => {
  const body = `repo: ${testEmail}\ngoal: Ship the parser.\ndone when:\n- One check.\n`;
  const item = evaluateIssue({ issue: makeIssue({ title: `Contact ${testEmail}`, body }), action: null, changes: null }, { allow, intakeAllow });
  assert.equal(item.state, 'refused');
  assert.equal(item.refuse_reason, 'private_data');
  assert.equal(item.repo, '');
  assert.equal(item.id, 'unknown#9100');
  assert.equal(item.title, 'Refused task');
  assert.equal(JSON.stringify(item).includes(testEmail), false);
  const dir = mkdtempSync(join(tmpdir(), 'titan-intake-private-'));
  try {
    const payloadPath = join(dir, 'payload.json');
    const queuePath = join(dir, 'queue.json');
    writeFileSync(payloadPath, JSON.stringify({ action: 'opened', issue: makeIssue({ title: `Contact ${testEmail}`, body }) }));
    const cli = runNode('scripts/intake.mjs', ['--payload', payloadPath, '--out', queuePath, '--json']);
    assert.equal(cli.status, 0, cli.stderr);
    assert.equal(cli.stdout.includes(testEmail), false);
    assert.equal(cli.stderr.includes(testEmail), false);
    const json = JSON.parse(cli.stdout);
    assert.equal(json.items[0].refuse_reason, 'private_data');
    assert.equal(existsSync(queuePath), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('issue number and repo are the idempotent key and an edited task updates in place', () => {
  const first = processInput({ action: 'opened', issue: makeIssue() }, { allow, intakeAllow });
  const second = processInput(
    { action: 'edited', changes: { title: { from: 'Sample intake task' } }, issue: makeIssue({ title: 'Updated intake task', body: `repo: ${REPO}\ngoal: Ship a better parser.\ndone when:\n- The new check passes.\ndeadline: 2026-12-23\n` }) },
    { allow, intakeAllow, existingItems: first.queueItems },
  );
  assert.equal(second.queueItems.length, 1);
  assert.equal(second.queueItems[0].id, `${REPO}#9100`);
  assert.equal(second.queueItems[0].title, 'Updated intake task');
  assert.equal(second.queueItems[0].goal, 'Ship a better parser.');
  assert.deepEqual(second.queueItems[0].done_when, ['The new check passes.']);
  const doneItem = { ...first.queueItems[0], state: 'done' };
  const again = processInput({ action: 'opened', issue: makeIssue() }, { allow, intakeAllow, existingItems: [doneItem] });
  assert.equal(again.queueItems.length, 1);
  assert.equal(again.queueItems[0].state, 'done');
});

test('queue is sorted by deadline then id and the same input gives one stable sha256 across two builds', () => {
  const later = processInput(readJson(join(FIXTURES, 'case04_accept_edit_title.json')), { allow, intakeAllow }).items[0];
  const noDeadline = processInput(readJson(join(FIXTURES, 'case02_accept_no_deadline.json')), { allow, intakeAllow }).items[0];
  const early = processInput(readJson(join(FIXTURES, 'case01_accept_min.json')), { allow, intakeAllow }).items[0];
  const sorted = sortQueue([noDeadline, later, early]);
  assert.deepEqual(sorted.map((item) => item.id), [`${REPO}#9001`, `${REPO}#9004`, `${REPO}#9002`]);
  const first = buildQueue([noDeadline, later, early]);
  const second = buildQueue([early, noDeadline, later]);
  assert.equal(queueSha256(first), queueSha256(second));
  const dir = mkdtempSync(join(tmpdir(), 'titan-intake-hash-'));
  try {
    const queuePath = join(dir, 'task-queue.json');
    const payload = join(FIXTURES, 'case01_accept_min.json');
    const one = runNode('scripts/intake.mjs', ['--payload', payload, '--out', queuePath, '--push', '--json']);
    assert.equal(one.status, 0, one.stderr);
    const bytesOne = readFileSync(queuePath);
    const hashOne = createHash('sha256').update(bytesOne).digest('hex');
    const two = runNode('scripts/intake.mjs', ['--payload', payload, '--out', queuePath, '--push', '--json']);
    assert.equal(two.status, 0, two.stderr);
    const bytesTwo = readFileSync(queuePath);
    const hashTwo = createHash('sha256').update(bytesTwo).digest('hex');
    assert.equal(hashOne, hashTwo);
    const queue = readQueueFile(queuePath);
    assert.equal(queue.contract, '1');
    assert.ok(Array.isArray(queue.items));
    assert.equal(JSON.parse(bytesOne).items.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('intake CLI does not write a queue file without --push and does write with --push', () => {
  const dir = mkdtempSync(join(tmpdir(), 'titan-intake-cli-'));
  try {
    const queuePath = join(dir, 'task-queue.json');
    const payload = join(FIXTURES, 'case01_accept_min.json');
    const dry = runNode('scripts/intake.mjs', ['--payload', payload, '--out', queuePath, '--json']);
    assert.equal(dry.status, 0, dry.stderr);
    const dryJson = JSON.parse(dry.stdout);
    assert.equal(dryJson.pushed, false);
    assert.equal(existsSync(queuePath), false);
    assert.equal(dryJson.items[0].state, 'queued');
    const push = runNode('scripts/intake.mjs', ['--payload', payload, '--out', queuePath, '--push']);
    assert.equal(push.status, 0, push.stderr);
    assert.equal(existsSync(queuePath), true);
    assert.equal(readQueueFile(queuePath).items.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pull requests, drafts, closed issues and edits with no title change are ignored and never stored', () => {
  const expected = readJson(join(FIXTURES, 'expected.json'));
  for (const row of expected.ignored) {
    const result = processInput(readJson(join(FIXTURES, row.file)), { allow, intakeAllow });
    assert.equal(result.items.length, 0, row.case);
    assert.equal(result.ignored.length, 1, row.case);
    assert.equal(result.ignored[0].reason, row.expected_reason, row.case);
    assert.equal(result.queueItems.length, 0, row.case);
  }
  const draft = processInput({ action: 'opened', issue: makeIssue({ draft: true }) }, { allow, intakeAllow });
  assert.equal(draft.items.length, 0);
  assert.equal(draft.ignored[0].reason, 'draft_issue');
  const sameTitle = processInput(
    { action: 'edited', changes: { title: { from: 'Sample intake task' } }, issue: makeIssue() },
    { allow, intakeAllow },
  );
  assert.equal(sameTitle.items.length, 0);
  assert.equal(sameTitle.ignored[0].reason, 'edit_without_title_change');
  const newTitle = processInput(
    { action: 'edited', changes: { title: { from: 'Old title' } }, issue: makeIssue({ title: 'New title' }) },
    { allow, intakeAllow },
  );
  assert.equal(newTitle.items.length, 1);
  assert.equal(newTitle.items[0].state, 'queued');
});

test('task intake switch is off by default and off fetch writes nothing', async () => {
  assert.equal(isSwitchOn({}, TASK_INTAKE_SWITCH), false);
  assert.equal(isSwitchOn({ [TASK_INTAKE_SWITCH]: '1' }, TASK_INTAKE_SWITCH), true);
  const dir = mkdtempSync(join(tmpdir(), 'titan-intake-fetch-off-'));
  try {
    const payloadPath = join(dir, 'payload.json');
    let called = false;
    const fakeFetch = async () => {
      called = true;
      return { ok: true, json: async () => [] };
    };
    const result = await runIntakeFetch({ argv: ['--payload-out', payloadPath], env: { GITHUB_TOKEN: fakeToken }, fetchImpl: fakeFetch });
    assert.equal(result.code, 0);
    assert.equal(result.wrote, false);
    assert.match(result.message, /TITAN_ENABLE_TASK_INTAKE is off/);
    assert.equal(called, false);
    assert.equal(existsSync(payloadPath), false);
    const cli = runNode('scripts/intake-fetch.mjs', ['--payload-out', payloadPath], { TITAN_ENABLE_TASK_INTAKE: undefined, GITHUB_TOKEN: fakeToken });
    assert.equal(cli.status, 0, cli.stderr);
    assert.equal(cli.stdout.trim().split('\n').length, 1);
    assert.match(cli.stdout, /is off/);
    assert.equal(existsSync(payloadPath), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('missing token and no repo access print one line, write nothing and exit 0', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'titan-intake-fetch-token-'));
  try {
    const payloadPath = join(dir, 'payload.json');
    const missing = await runIntakeFetch({ argv: ['--payload-out', payloadPath], env: { [TASK_INTAKE_SWITCH]: '1' }, fetchImpl: async () => ({ ok: true, json: async () => [] }) });
    assert.equal(missing.code, 0);
    assert.equal(missing.wrote, false);
    assert.match(missing.message, /GITHUB_TOKEN is not set/);
    assert.equal(existsSync(payloadPath), false);
    const cli = runNode('scripts/intake-fetch.mjs', ['--payload-out', payloadPath], { TITAN_ENABLE_TASK_INTAKE: '1', GITHUB_TOKEN: undefined });
    assert.equal(cli.status, 0, cli.stderr);
    assert.equal(cli.stdout.trim().split('\n').length, 1);
    assert.match(cli.stdout, /GITHUB_TOKEN is not set/);
    assert.equal(existsSync(payloadPath), false);
    const noAccess = await runIntakeFetch({
      argv: ['--payload-out', payloadPath],
      env: { [TASK_INTAKE_SWITCH]: '1', GITHUB_TOKEN: fakeToken },
      fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ message: 'forbidden' }) }),
    });
    assert.equal(noAccess.code, 0);
    assert.equal(noAccess.wrote, false);
    assert.match(noAccess.message, /no access to shreyas-tech7\/projects-hq/);
    assert.equal(existsSync(payloadPath), false);
    let calls = 0;
    const fetched = await fetchIssues({
      repos: ['shreyas-tech7/projects-hq'],
      token: fakeToken,
      fetchImpl: async (_url, opts) => {
        calls += 1;
        assert.equal(opts.method, 'GET');
        return { ok: false, status: 404, json: async () => ({}) };
      },
    });
    assert.equal(calls, 1);
    assert.equal(fetched.ok, false);
    assert.equal(fetched.issues.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fetch with access writes the payload file, calls the parser in dry-run mode and never writes a queue', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'titan-intake-fetch-ok-'));
  try {
    const payloadPath = join(dir, 'payload.json');
    const queuePath = join(dir, 'task-queue.json');
    const issue = readJson(join(FIXTURES, 'case01_accept_min.json')).issue;
    let seenMethod = null;
    const result = await runIntakeFetch({
      argv: ['--payload-out', payloadPath, '--out', queuePath, '--root', ROOT],
      env: { [TASK_INTAKE_SWITCH]: '1', GITHUB_TOKEN: fakeToken },
      fetchImpl: async (_url, opts) => {
        seenMethod = opts.method;
        return { ok: true, status: 200, json: async () => [issue] };
      },
    });
    assert.equal(seenMethod, 'GET');
    assert.equal(result.code, 0, result.message);
    assert.equal(result.wrote, true);
    assert.equal(result.dryRun, true);
    assert.equal(existsSync(payloadPath), true);
    const written = readJson(payloadPath);
    assert.equal(written.length, 1);
    assert.equal(written[0].number, 9001);
    assert.equal(existsSync(queuePath), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('brief joins 3 queued tasks and 1 refused task, puts queued first, keeps exact done when and stays under 40 lines', () => {
  const now = '2026-12-21T12:00:00Z';
  const signal = { id: 'sample-signal', kind: 'repo-docs', repo: REPO, subject: 'Sample signal', severity: 2, why: 'Sample reason.', fix_hint: 'Run the sample check.', evidence: { path: 'README.md' } };
  const queue = {
    contract: '1',
    items: [
      { id: `${REPO}#9201`, issue_number: 9201, title: 'Late queued task', repo: REPO, goal: 'Second goal.', done_when: ['Second exact line.'], deadline: '2026-12-27', created_at: now, state: 'queued' },
      { id: `${REPO}#9202`, issue_number: 9202, title: 'Early queued task', repo: REPO, goal: 'First goal.', done_when: ['First exact line.', 'Extra exact line.'], deadline: '2026-12-22', created_at: now, state: 'queued' },
      { id: `${REPO}#9203`, issue_number: 9203, title: 'No deadline task', repo: REPO, goal: 'Third goal.', done_when: ['Third exact line.'], deadline: null, created_at: now, state: 'queued' },
      { id: 'stranger/private-repo#9204', issue_number: 9204, title: 'Refused sample task', repo: 'stranger/private-repo', goal: '', done_when: [], deadline: null, created_at: now, state: 'refused', refuse_reason: 'repo_not_allowed' },
      { id: `${REPO}#9205`, issue_number: 9205, title: 'Far future task', repo: REPO, goal: 'Far goal.', done_when: ['Far exact line.'], deadline: '2027-03-01', created_at: now, state: 'queued' },
    ],
  };
  assert.equal(QUEUE_WINDOW_DAYS, 14);
  const brief = buildBrief({ radar: { signals: [signal], scan_seconds: 1 }, graph: { nodes: [], edges: [] }, queue, now });
  assert.equal(brief.queued.length, 3);
  assert.equal(brief.refused.length, 1);
  assert.deepEqual(brief.queued.map((task) => task.issue_number), [9202, 9201, 9203]);
  assert.equal(brief.refused[0].refuse_reason, 'repo_not_allowed');
  const markdown = renderBriefMarkdown(brief, { nodes: [], edges: [] });
  const lines = markdown.trimEnd().split('\n');
  assert.ok(lines.length <= MAX_LINES, `brief has ${lines.length} lines`);
  assert.match(markdown, /## Queued tasks/);
  assert.match(markdown, /## Refused tasks/);
  assert.match(markdown, /First exact line\. \| Extra exact line\./);
  assert.match(markdown, /Second exact line\./);
  assert.match(markdown, /Third exact line\./);
  assert.match(markdown, /Refused sample task: repo_not_allowed/);
  assert.match(markdown, /\[shreyas-tech7\/TITAN-Runner\] #9202/);
  assert.equal(markdown.includes('Far exact line.'), false);
  assert.equal(markdown.includes('remote task'), false);
  assert.ok(markdown.indexOf('## Queued tasks') < markdown.indexOf('## Top 5'));
  assert.ok(markdown.indexOf('## Top 5') < markdown.indexOf('## Refused tasks'));
});

test('intake allow list holds logins only and the committed queue file is valid and sorted', () => {
  assert.ok(intakeAllow.owners.length > 0);
  for (const owner of intakeAllow.owners) assert.equal(owner.includes('@'), false);
  const dir = mkdtempSync(join(tmpdir(), 'titan-intake-allow-'));
  try {
    const bad = join(dir, 'allow.json');
    writeFileSync(bad, JSON.stringify({ owners: [testEmail] }));
    assert.throws(() => loadIntakeAllow(bad), /logins only/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const queue = readQueueFile(join(ROOT, 'data', 'task-queue.json'));
  assert.equal(queue.contract, '1');
  assert.ok(Array.isArray(queue.items));
  assert.deepEqual(sortQueue(queue.items), queue.items);
  const merged = mergeQueueItems(queue.items, []);
  assert.deepEqual(merged, queue.items);
});
