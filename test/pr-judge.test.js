import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUBRIC = readFileSync(join(REPO_ROOT, 'test', 'fixtures', 'pr-judge', 'rubric.txt'), 'utf8');
const FLAWED_DIFF = readFileSync(join(REPO_ROOT, 'test', 'fixtures', 'pr-judge', 'seeded_flawed.diff'), 'utf8');
const CLEAN_DIFF = readFileSync(join(REPO_ROOT, 'test', 'fixtures', 'pr-judge', 'clean.diff'), 'utf8');
const OWNER = 'shreyas-tech7';

// Local stub: a fake GitHub API and a fake OpenAI-compatible provider. No key needed.
let server;
let baseUrl;
const comments = [];
const writes = [];

function modelAnswer(rubricText, diff) {
  const checks = [];
  for (const line of rubricText.split('\n')) {
    const m = line.trim().match(/^\d+[.)]\s+(.*)$/);
    if (m) checks.push(m[1]);
  }
  const touchesWorkerOrDashboard = /^\+\+\+ b\/(?:worker|dashboard)\//m.test(diff);
  const items = checks.map((check) => {
    if (/worker\/ and dashboard\/ are untouched/i.test(check)) {
      if (touchesWorkerOrDashboard) {
        return { check, verdict: 'no', evidence: 'The diff changes a file under worker/.' };
      }
      return { check, verdict: 'yes', evidence: 'The diff changes no file under worker/ or dashboard/.' };
    }
    return { check, verdict: 'yes', evidence: `The diff shows no flaw for this check: ${check}` };
  });
  return JSON.stringify({ checks: items });
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => resolve(data));
  });
}

before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const body = await readBody(req);
    if (req.method !== 'GET') writes.push({ method: req.method, path: url.pathname });
    const send = (status, payload, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    };

    const pr = url.pathname.match(/^\/github\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)$/);
    if (pr && req.method === 'GET') {
      const [, owner, repo, num] = pr;
      const number = Number(num);
      const isPrivate = number === 43;
      if ((req.headers.accept ?? '').includes('diff')) {
        return send(200, number === 42 ? CLEAN_DIFF : FLAWED_DIFF, 'text/plain');
      }
      return send(200, {
        number,
        base: { repo: { private: isPrivate, owner: { login: owner }, full_name: `${owner}/${repo}` } },
      });
    }

    const commentRoute = url.pathname.match(/^\/github\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/comments$/);
    if (commentRoute && req.method === 'POST') {
      const payload = JSON.parse(body);
      comments.push({ owner: commentRoute[1], repo: commentRoute[2], number: Number(commentRoute[3]), body: payload.body });
      return send(201, { id: comments.length });
    }

    if (url.pathname === '/v1/chat/completions' && req.method === 'POST') {
      const payload = JSON.parse(body);
      const user = payload.messages.find((m) => m.role === 'user')?.content ?? '';
      const rubricText = user.split('\nPR diff:')[0];
      const diff = user.split('\nPR diff:')[1] ?? '';
      const content = modelAnswer(rubricText, diff);
      return send(200, { choices: [{ message: { role: 'assistant', content } }] });
    }

    return send(404, { error: `no route ${req.method} ${url.pathname}` });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

function runJudge({ prUrl, rubric = RUBRIC, stub = true, owner = OWNER, comment = true }) {
  const env = {
    ...process.env,
    PR_URL: prUrl,
    RUBRIC: rubric,
    PR_JUDGE_OWNER: owner,
    TITAN_ENABLE_JUDGE_COMMENT: comment ? '1' : '',
    GITHUB_TOKEN: 'test-token-not-a-real-secret',
    GITHUB_API_BASE: `${baseUrl}/github`,
    PR_JUDGE_STUB_BASE_URL: stub ? `${baseUrl}/v1` : '',
    PR_JUDGE_STUB_KEY: stub ? 'stub-key' : '',
    PR_JUDGE_STUB_MODEL: stub ? 'stub-model' : '',
    GROQ_API_KEY: '',
    GROQ_MODEL: '',
    OPENROUTER_API_KEY: '',
    OPENROUTER_MODEL: '',
    GEMINI_API_KEY: '',
    GEMINI_MODEL: '',
    HF_API_KEY: '',
    HF_MODEL: '',
  };
  // Spawn without blocking the event loop: the stub server runs in this process.
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [join(REPO_ROOT, 'scripts', 'pr_judge.py')], { cwd: REPO_ROOT, env });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('judge script timed out')); }, 30000);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
  });
}

test('seeded flawed PR: the touched worker/ check gets "no", the score is 5/6, and one comment is posted', async () => {
  comments.length = 0;
  writes.length = 0;
  const res = await runJudge({ prUrl: `https://github.com/${OWNER}/TITAN-Runner/pull/41` });
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  assert.equal(comments.length, 1);
  const body = comments[0].body;
  assert.match(body, /worker\/ and dashboard\/ are untouched\.\*\*: no\./);
  assert.match(body, /Score: 5\/6/);
  assert.match(body, /- Provider: stub/);
  assert.match(body, /- Model: stub-model/);
  assert.match(body, /- Family: stub/);
  assert.match(body, /Assume flaws exist\. Grade each check yes or no with one line of evidence\. No partial credit\./);
  assert.equal(comments[0].number, 41);
  // The only GitHub write is the one comment POST. The other POST is the model call on the stub.
  assert.deepEqual(writes, [
    { method: 'POST', path: '/v1/chat/completions' },
    { method: 'POST', path: `/github/repos/${OWNER}/TITAN-Runner/issues/41/comments` },
  ]);
});

test('clean diff: every rubric check gets "yes" and the score is 6/6', async () => {
  comments.length = 0;
  writes.length = 0;
  const res = await runJudge({ prUrl: `https://github.com/${OWNER}/TITAN-Runner/pull/42` });
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  assert.equal(comments.length, 1);
  const body = comments[0].body;
  assert.match(body, /Score: 6\/6/);
  assert.doesNotMatch(body, /: no\./);
  assert.deepEqual(writes, [
    { method: 'POST', path: '/v1/chat/completions' },
    { method: 'POST', path: `/github/repos/${OWNER}/TITAN-Runner/issues/42/comments` },
  ]);
});

test('refuses a private repository and posts no comment', async () => {
  comments.length = 0;
  writes.length = 0;
  const res = await runJudge({ prUrl: `https://github.com/${OWNER}/TITAN-Runner/pull/43` });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /not public/);
  assert.equal(comments.length, 0);
  assert.deepEqual(writes, []);
});

test('refuses a repository that the owner does not own and posts no comment', async () => {
  comments.length = 0;
  writes.length = 0;
  const res = await runJudge({ prUrl: 'https://github.com/someone-else/repo/pull/41' });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /not the owner/);
  assert.equal(comments.length, 0);
  assert.deepEqual(writes, []);
});

test('with the comment switch off: exits with a clear message and posts no comment', async () => {
  comments.length = 0;
  writes.length = 0;
  const res = await runJudge({ prUrl: `https://github.com/${OWNER}/TITAN-Runner/pull/41`, comment: false });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /TITAN_ENABLE_JUDGE_COMMENT/);
  assert.match(res.stderr, /No comment was posted/);
  assert.equal(comments.length, 0);
  assert.deepEqual(writes, []);
});

test('with no provider key: exits with a clear message that names GROQ_API_KEY and posts no comment', async () => {
  comments.length = 0;
  writes.length = 0;
  const res = await runJudge({ prUrl: `https://github.com/${OWNER}/TITAN-Runner/pull/41`, stub: false });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /GROQ_API_KEY/);
  assert.match(res.stderr, /no comment was posted/);
  assert.equal(comments.length, 0);
  assert.deepEqual(writes, []);
});
