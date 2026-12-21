#!/usr/bin/env node
/**
 * @file T4 task intake parser. Reads one issue webhook payload or an array of
 * REST issue objects and puts safe tasks into one queue.
 *
 *   node scripts/intake.mjs --payload <file> [--json] [--out <path>] [--push]
 *
 * --push is off by default. Without --push the parser writes no file and does
 * not change the queue. It never writes, comments on, labels or closes an issue.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAllowList } from '../src/security/allowlist.js';
import { SECRET_PATTERNS } from '../src/lib/redact.js';
import { findPii } from '../src/lib/pii.js';

export const DEFAULT_QUEUE = join('data', 'task-queue.json');
export const DEFAULT_INTAKE_ALLOW = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'intake-allow.json');
export const TASK_LABEL = 'buffy:task';
export const REFUSE_REASONS = Object.freeze([
  'no_buffy_label',
  'no_owner_author',
  'no_done_when',
  'no_goal',
  'repo_not_allowed',
  'private_data',
]);
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function byString(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Load the owner login list from config/intake-allow.json. Logins only, never emails. */
export function loadIntakeAllow(path = DEFAULT_INTAKE_ALLOW) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(raw?.owners) || raw.owners.length === 0) {
    throw new Error('config/intake-allow.json: owners must be a non-empty list');
  }
  const owners = raw.owners.map((item) => {
    if (typeof item !== 'string' || item.trim() === '') {
      throw new Error('config/intake-allow.json: each owner must be a non-empty login');
    }
    const login = item.trim();
    if (login.includes('@')) throw new Error('config/intake-allow.json: owners must hold logins only, not emails');
    return login.toLowerCase();
  });
  return Object.freeze({ owners: Object.freeze(owners) });
}

function labelNames(issue) {
  return (issue?.labels ?? [])
    .map((label) => (typeof label === 'string' ? label : label?.name))
    .filter((name) => typeof name === 'string' && name.length > 0);
}

function loginOf(issue) {
  const raw = issue?.user?.login ?? issue?.author?.login ?? issue?.author ?? issue?.user;
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

/** True when text holds an email address, a phone-like number or a token-like string. */
export function hasPrivateData(text) {
  if (typeof text !== 'string' || text.length === 0) return false;
  if (new RegExp(EMAIL_PATTERN.source).test(text)) return true;
  if (findPii(text).length > 0) return true;
  for (const pattern of SECRET_PATTERNS) {
    const re = new RegExp(pattern.source, pattern.flags);
    if (re.test(text)) return true;
  }
  return false;
}

/** True only for a real calendar date in YYYY-MM-DD form. */
export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Keep a repo value only when it has the safe owner/repo shape and no private data. */
export function safeRepoName(value) {
  const text = String(value ?? '').trim();
  if (!REPO_PATTERN.test(text)) return '';
  if (hasPrivateData(text)) return '';
  return text;
}

/** Parse repo, goal, done when lines and optional ISO deadline from an issue body. */
export function parseTaskBody(body) {
  const text = String(body ?? '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const parsed = { repo: '', goal: '', done_when: [], deadline: null };
  let field = null;
  const keyFor = (line) => {
    const m = line.match(/^\s*(repo|goal|done when|deadline)\s*:\s*(.*)$/i);
    if (!m) return null;
    return { key: m[1].toLowerCase(), value: m[2].trim() };
  };
  for (const line of lines) {
    const key = keyFor(line);
    if (key) {
      if (key.key === 'repo') {
        parsed.repo = key.value.replace(/^`|`$/g, '').trim();
        field = null;
      } else if (key.key === 'goal') {
        parsed.goal = key.value;
        field = 'goal';
      } else if (key.key === 'done when') {
        field = 'done_when';
        if (key.value) parsed.done_when.push(key.value.replace(/^\s*[-*]\s*/, '').trim());
      } else if (key.key === 'deadline') {
        const raw = key.value.replace(/^`|`$/g, '').trim();
        parsed.deadline = isValidIsoDate(raw) ? raw : null;
        field = null;
      }
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      if (field === 'goal') field = null;
      continue;
    }
    if (field === 'goal') {
      parsed.goal = parsed.goal ? `${parsed.goal} ${trimmed}` : trimmed;
    } else if (field === 'done_when') {
      const item = trimmed.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim();
      if (item) parsed.done_when.push(item);
    }
  }
  parsed.goal = parsed.goal.replace(/\s+/g, ' ').trim();
  return parsed;
}

/** Turn a webhook payload or REST array into issue records with action metadata. */
export function normalizePayload(payload) {
  if (Array.isArray(payload)) return payload.map((issue) => ({ issue, action: null, changes: null }));
  if (payload && typeof payload === 'object' && payload.issue && typeof payload.issue === 'object') {
    return [{ issue: payload.issue, action: typeof payload.action === 'string' ? payload.action : null, changes: payload.changes ?? null }];
  }
  if (payload && typeof payload === 'object' && 'number' in payload) {
    return [{ issue: payload, action: null, changes: null }];
  }
  throw new Error('intake payload must be a GitHub issue webhook or an array of issue objects');
}

/** Decide if one issue record must be ignored. */
export function ignoreReason(record) {
  const issue = record.issue;
  if (issue?.pull_request || /\/pull\/\d+/.test(String(issue?.html_url ?? ''))) return 'pull_request';
  if (issue?.draft === true || issue?.is_draft === true) return 'draft_issue';
  if (issue?.state && issue.state !== 'open') return 'closed_issue';
  if (record.action === 'edited') {
    const change = record.changes?.title;
    const titleChanged = Boolean(change && typeof change === 'object' && (typeof change.from !== 'string' || change.from !== issue?.title));
    if (!titleChanged) return 'edit_without_title_change';
  }
  return null;
}

function makeItem(fields) {
  const item = {
    id: `${fields.repo || 'unknown'}#${fields.issue_number}`,
    issue_number: fields.issue_number,
    title: fields.title,
    repo: fields.repo,
    goal: fields.goal,
    done_when: fields.done_when,
    deadline: fields.deadline,
    created_at: fields.created_at,
    state: fields.state,
  };
  if (fields.state === 'refused') item.refuse_reason = fields.refuse_reason;
  return item;
}

/** Evaluate one issue record. Returns an item or null when ignored. */
export function evaluateIssue(record, { allow, intakeAllow, existingItems = [] } = {}) {
  const issue = record?.issue;
  const ignored = ignoreReason(record);
  if (ignored) {
    return {
      ignored: true,
      reason: ignored,
      issue_number: Number.isInteger(Number(issue?.number)) ? Number(issue.number) : null,
      repo: safeRepoName(parseTaskBody(issue?.body).repo),
    };
  }
  const number = Number(issue?.number);
  const issueNumber = Number.isInteger(number) && number > 0 ? number : 0;
  const rawTitle = typeof issue?.title === 'string' ? issue.title.trim() : '';
  const rawBody = typeof issue?.body === 'string' ? issue.body : '';
  const parsed = parseTaskBody(rawBody);
  const repo = parsed.repo;
  const privateHit = hasPrivateData(`${rawTitle}\n${rawBody}`);
  const safeTitle = privateHit && hasPrivateData(rawTitle) ? 'Refused task' : rawTitle;
  const createdAt = typeof issue?.created_at === 'string' ? issue.created_at : null;
  const labels = labelNames(issue);
  const login = loginOf(issue);
  const owners = intakeAllow?.owners ?? [];
  const allowedRepos = allow?.repos ?? [];
  const storedRepo = privateHit ? safeRepoName(repo) : repo;
  const existing = existingItems.find((item) => item.id === `${storedRepo || 'unknown'}#${issueNumber}`);

  const base = {
    issue_number: issueNumber,
    title: safeTitle,
    repo: storedRepo || '',
    goal: privateHit ? '' : parsed.goal,
    done_when: privateHit ? [] : parsed.done_when,
    deadline: privateHit ? null : parsed.deadline,
    created_at: createdAt,
  };
  const refuse = (reason) => makeItem({ ...base, state: 'refused', refuse_reason: reason });

  if (!labels.includes(TASK_LABEL)) return refuse('no_buffy_label');
  if (!login || !owners.includes(login)) return refuse('no_owner_author');
  if (privateHit) return refuse('private_data');
  if (!repo || !allowedRepos.includes(repo)) return refuse('repo_not_allowed');
  if (parsed.done_when.length === 0) return refuse('no_done_when');
  if (!parsed.goal) return refuse('no_goal');
  return makeItem({ ...base, state: existing?.state === 'done' ? 'done' : 'queued' });
}

/** Merge new items into existing items by id, then sort by deadline and id. */
export function sortQueue(items) {
  return [...items].sort((a, b) => {
    const ad = a?.deadline || '9999-99-99';
    const bd = b?.deadline || '9999-99-99';
    return byString(ad, bd) || byString(a?.id ?? '', b?.id ?? '');
  });
}

export function mergeQueueItems(existingItems = [], newItems = []) {
  const map = new Map();
  for (const item of existingItems) if (item?.id) map.set(item.id, item);
  for (const item of newItems) if (item?.id) map.set(item.id, item);
  return sortQueue([...map.values()]);
}

export function buildQueue(items = []) {
  return { contract: '1', items: sortQueue(items) };
}

export function queueSha256(queue) {
  return createHash('sha256').update(`${JSON.stringify(buildQueue(queue.items ?? []), null, 2)}\n`).digest('hex');
}

/** Process a payload object or array. Never returns raw body text. */
export function processInput(payload, opts = {}) {
  const records = normalizePayload(payload);
  const items = [];
  const ignored = [];
  for (const record of records) {
    const result = evaluateIssue(record, opts);
    if (result.ignored) ignored.push(result);
    else items.push(result);
  }
  const queueItems = mergeQueueItems(opts.existingItems ?? [], items);
  return {
    items,
    ignored,
    queueItems,
    counts: {
      accepted: items.filter((item) => item.state === 'queued' || item.state === 'done').length,
      refused: items.filter((item) => item.state === 'refused').length,
      ignored: ignored.length,
    },
  };
}

export function readQueueFile(path) {
  if (!existsSync(path)) return { contract: '1', items: [] };
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (Array.isArray(raw)) return buildQueue(raw);
  if (!raw || !Array.isArray(raw.items)) throw new Error(`queue file is not valid: ${path}`);
  return buildQueue(raw.items);
}

function parseArgs(argv) {
  const opts = { payload: null, json: false, out: null, push: false, root: process.cwd() };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--payload' && argv[i + 1]) opts.payload = argv[++i];
    else if (arg === '--json') opts.json = true;
    else if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--push') opts.push = true;
    else if (arg === '--root' && argv[i + 1]) opts.root = argv[++i];
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.payload) {
    console.error('intake: give --payload <file>.');
    process.exit(2);
  }
  const root = resolve(opts.root);
  let result;
  let queuePath = null;
  try {
    const payload = JSON.parse(readFileSync(resolve(opts.payload), 'utf8'));
    const allow = loadAllowList(join(root, 'config', 'allow.json'));
    const intakeAllow = loadIntakeAllow(join(root, 'config', 'intake-allow.json'));
    queuePath = resolve(opts.out ?? join(root, DEFAULT_QUEUE));
    const existingItems = opts.push ? readQueueFile(queuePath).items : [];
    result = processInput(payload, { allow, intakeAllow, existingItems });
    if (opts.push) {
      const queue = buildQueue(result.queueItems);
      mkdirSync(dirname(queuePath), { recursive: true });
      writeFileSync(queuePath, `${JSON.stringify(queue, null, 2)}\n`);
    }
  } catch (err) {
    console.error(`intake: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  if (opts.json) {
    console.log(JSON.stringify({ items: result.items, ignored: result.ignored, counts: result.counts, pushed: opts.push, queue_path: opts.push ? queuePath : null }, null, 2));
  } else {
    for (const item of result.items) {
      console.log(`${item.state}\t${item.id}\t${item.title}${item.refuse_reason ? `\t${item.refuse_reason}` : ''}`);
    }
    for (const row of result.ignored) console.log(`ignored\t${row.repo || 'unknown'}#${row.issue_number}\t${row.reason}`);
    console.log(`intake: accepted ${result.counts.accepted}, refused ${result.counts.refused}, ignored ${result.counts.ignored}, push ${opts.push ? 'on' : 'off'}`);
  }
}

const invokedDirectly = process.argv[1] && /[\\/]intake\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
