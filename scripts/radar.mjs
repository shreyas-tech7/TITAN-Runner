#!/usr/bin/env node
/**
 * @file T3 radar scan. Reads allowed repos and returns plain signals.
 *
 *   node scripts/radar.mjs --scan [--json] [--out <path>] [--fixtures <dir>]
 *
 * Signals are pure functions. Fixture mode reads a snapshot file and makes no
 * network calls. Live mode reads local files and uses GitHub reads only when a
 * token is present. Every repo must be on the allow list reader.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { guardTarget, loadAllowList } from '../src/security/allowlist.js';
import { SECRET_PATTERNS } from '../src/lib/redact.js';
import { createGitHubClient } from '../src/github.js';
import { queryStale } from './context-query.mjs';

export const DEFAULT_OUT = join('data', 'radar.json');
const DAY_MS = 24 * 60 * 60 * 1000;
const STRICT_SECRET_PATTERNS = SECRET_PATTERNS.slice(0, -3);

function byString(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function validDate(value) {
  const t = Date.parse(value ?? '');
  return Number.isFinite(t) ? t : null;
}

export function ageDays(now, iso) {
  const t = validDate(iso);
  if (t === null) return null;
  const n = validDate(now);
  if (n === null) return null;
  return (n - t) / DAY_MS;
}

function signal(fields) {
  return {
    id: fields.id,
    kind: fields.kind,
    repo: fields.repo,
    subject: fields.subject,
    severity: fields.severity,
    why: fields.why,
    fix_hint: fields.fix_hint,
    evidence: fields.evidence ?? {},
  };
}

/** Signal 1: failing or missing CI on the default branch. */
export function signalCiDefault(repo, data) {
  const branch = data?.branch || 'main';
  const status = data?.ci?.default_branch_status;
  if (status === 'failure') {
    return [signal({
      id: `ci:${repo}:${branch}`,
      kind: 'ci-default',
      repo,
      subject: `Default branch CI is failing on ${branch}`,
      severity: 4,
      why: `The latest check run on ${branch} did not pass.`,
      fix_hint: `Run: gh run list --branch ${branch} --limit 5`,
      evidence: { branch, status },
    })];
  }
  if (status === 'missing' || data?.ci?.present === false) {
    return [signal({
      id: `ci:${repo}:${branch}`,
      kind: 'ci-default',
      repo,
      subject: `Default branch has no CI on ${branch}`,
      severity: 3,
      why: 'No check run exists for the default branch.',
      fix_hint: `Open: https://github.com/${repo}/actions`,
      evidence: { branch, status: status || 'missing' },
    })];
  }
  return [];
}

/** Signal 2: a red Dependabot or dependency PR open longer than 3 days. */
export function signalDependencyPullRequests(repo, data, now) {
  const out = [];
  for (const pr of data?.pulls ?? []) {
    if (pr?.state && pr.state !== 'open') continue;
    const author = String(pr?.author?.login ?? pr?.user?.login ?? pr?.author ?? '').toLowerCase();
    const labels = (pr?.labels ?? []).map((l) => String(typeof l === 'string' ? l : l?.name ?? '').toLowerCase());
    const isDependency = pr?.dependabot === true || author.includes('dependabot') || labels.some((l) => l === 'dependencies' || l === 'dependency');
    if (!isDependency) continue;
    const age = ageDays(now, pr.created_at);
    const red = pr.checks === 'failure' || pr.checks === 'red' || pr.conclusion === 'failure';
    if (age === null || age <= 3 || !red) continue;
    out.push(signal({
      id: `dependabot:${repo}#${pr.number}`,
      kind: 'dependabot-pr',
      repo,
      subject: `Dependency PR #${pr.number} is red after ${Math.floor(age)} days`,
      severity: 4,
      why: `The PR is open for more than 3 days and its checks fail: ${pr.title ?? 'dependency update'}.`,
      fix_hint: `Open: https://github.com/${repo}/pull/${pr.number}`,
      evidence: { number: pr.number, title: pr.title ?? '', age_days: Math.floor(age), checks: pr.checks ?? pr.conclusion ?? 'failure' },
    }));
  }
  return out;
}

/** Signal 3: an open PR with no review request and no activity for 5 days. */
export function signalInactivePullRequests(repo, data, now) {
  const out = [];
  for (const pr of data?.pulls ?? []) {
    if (pr?.state && pr.state !== 'open') continue;
    if (pr.review_requested === true) continue;
    const age = ageDays(now, pr.updated_at ?? pr.created_at);
    if (age === null || age <= 5) continue;
    out.push(signal({
      id: `pr-inactive:${repo}#${pr.number}`,
      kind: 'stale-pr',
      repo,
      subject: `PR #${pr.number} has no review request and no activity for ${Math.floor(age)} days`,
      severity: 3,
      why: `The PR has no reviewer and no update since ${pr.updated_at ?? pr.created_at}.`,
      fix_hint: `Open: https://github.com/${repo}/pull/${pr.number}`,
      evidence: { number: pr.number, title: pr.title ?? '', updated_at: pr.updated_at ?? pr.created_at ?? null, age_days: Math.floor(age) },
    }));
  }
  return out;
}

/** Signal 4: a workflow that failed 2 or more times in the last 24 hours. */
export function signalWorkflowFailures(repo, data, now) {
  const nowMs = validDate(now);
  if (nowMs === null) return [];
  const counts = new Map();
  for (const run of data?.workflow_runs ?? []) {
    const conclusion = String(run?.conclusion ?? '').toLowerCase();
    const at = validDate(run?.at ?? run?.updated_at ?? run?.created_at);
    if (!['failure', 'timed_out', 'startup_failure'].includes(conclusion) || at === null) continue;
    if (at > nowMs || at < nowMs - DAY_MS) continue;
    const name = String(run.workflow ?? run.name ?? 'workflow');
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const out = [];
  for (const [workflow, count] of [...counts.entries()].sort((a, b) => byString(a[0], b[0]))) {
    if (count < 2) continue;
    out.push(signal({
      id: `workflow-fail:${repo}:${workflow}`,
      kind: 'workflow-failures',
      repo,
      subject: `Workflow ${workflow} failed ${count} times in 24 hours`,
      severity: 4,
      why: `The workflow failed ${count} times in the last 24 hours.`,
      fix_hint: `Run: gh run list --workflow "${workflow}" --limit 5`,
      evidence: { workflow, failures: count, window_hours: 24 },
    }));
  }
  return out;
}

function isDocumentedExampleLine(line) {
  return /\b(example|sample|fake|placeholder|not a secret|documented)\b/i.test(line);
}

/** Signal 5: a hardcoded secret or a High finding from sentinel gate. */
export function signalSecretsAndSentinel(repo, data) {
  const out = [];
  const seenPaths = new Set();
  for (const [path, raw] of Object.entries(data?.files ?? {}).sort((a, b) => byString(a[0], b[0]))) {
    if (typeof raw !== 'string') continue;
    if (/^(test\/fixtures|node_modules|\.git)\//.test(path)) continue;
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (isDocumentedExampleLine(lines[i])) continue;
      let hit = false;
      for (const pattern of STRICT_SECRET_PATTERNS) {
        const re = new RegExp(pattern.source, pattern.flags);
        const match = re.exec(lines[i]);
        if (match && !/TOKEN|SECRET|PLACEHOLDER|REDACTED|YOUR_/i.test(match[0])) {
          hit = true;
          break;
        }
      }
      if (!hit) continue;
      const id = `secret:${repo}:${path}`;
      if (seenPaths.has(id)) continue;
      seenPaths.add(id);
      out.push(signal({
        id,
        kind: 'secret',
        repo,
        subject: `Hardcoded secret in ${path} line ${i + 1}`,
        severity: 5,
        why: 'A line matches a known secret pattern and is not marked as an example.',
        fix_hint: `Open: https://github.com/${repo}/blob/main/${path} then rotate the key`,
        evidence: { path, line: i + 1 },
      }));
    }
  }
  for (const finding of data?.sentinel_findings ?? []) {
    const severity = String(finding?.severity ?? '').toLowerCase();
    if (severity !== 'high' && severity !== 'critical') continue;
    const path = String(finding.path ?? 'unknown');
    const rule = String(finding.rule ?? 'sentinel');
    out.push(signal({
      id: `sentinel:${repo}:${path}:${rule}`,
      kind: 'sentinel-high',
      repo,
      subject: `Sentinel gate ${finding.severity} finding: ${rule} in ${path}`,
      severity: 5,
      why: `sentinel gate reports a ${finding.severity} finding on the repo.`,
      fix_hint: `Run: sentinel gate --repo ${repo}`,
      evidence: { path, rule, severity: finding.severity, line: finding.line ?? null },
    }));
  }
  return out;
}

const ADVISORY_SEVERITY = { critical: 5, high: 4, moderate: 3, medium: 3, low: 2 };

/** Signal 6: a dependency advisory in a lockfile. */
export function signalLockfileAdvisories(repo, data) {
  const out = [];
  for (const [lockfile, advisories] of Object.entries(data?.lockfiles ?? {}).sort((a, b) => byString(a[0], b[0]))) {
    if (!Array.isArray(advisories)) continue;
    for (const adv of advisories) {
      const name = String(adv?.package ?? adv?.name ?? 'package');
      const advisory = String(adv?.advisory ?? adv?.id ?? 'advisory');
      const sev = String(adv?.severity ?? 'medium').toLowerCase();
      out.push(signal({
        id: `advisory:${repo}:${lockfile}:${name}:${advisory}`,
        kind: 'lockfile-advisory',
        repo,
        subject: `${name} ${adv?.version ?? ''} has advisory ${advisory}`.trim(),
        severity: ADVISORY_SEVERITY[sev] ?? 3,
        why: `Lockfile ${lockfile} lists ${name} with advisory ${advisory}.`,
        fix_hint: `Run: npm audit --package-lock-only --prefix ${dirname(lockfile) === '.' ? '.' : dirname(lockfile)}`,
        evidence: { lockfile, package: name, version: adv?.version ?? null, advisory, severity: adv?.severity ?? 'Medium' },
      }));
    }
  }
  return out;
}

/** Signal 7: a doc or decision older than the code it describes. */
export function signalStaleDocs(repo, graph) {
  const out = [];
  for (const node of queryStale(graph)) {
    const nodeRepo = typeof node.repo === 'string' && node.repo ? node.repo : repo;
    out.push(signal({
      id: `stale:${nodeRepo}:${node.id}`,
      kind: 'stale-doc',
      repo: nodeRepo,
      subject: `${node.path ?? node.id} is older than the newest change`,
      severity: 2,
      why: 'The context graph marks this doc or decision older than the newest changed node.',
      fix_hint: `Run: node scripts/context-graph.mjs --build after you edit ${node.path ?? node.id}`,
      evidence: { node_id: node.id, path: node.path ?? null, updated_at: node.updated_at ?? null },
    }));
  }
  return out;
}

export function parseGoalDates(text) {
  const out = [];
  const parts = String(text ?? '').split(/^##\s+/m).slice(1);
  for (const part of parts) {
    const lines = part.split(/\r?\n/);
    const heading = lines[0]?.trim() ?? '';
    const idMatch = heading.match(/^(T\d+)\b/i);
    const goalId = idMatch ? idMatch[1].toLowerCase() : heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'goal';
    for (const line of lines) {
      const m = line.match(/\b(?:Target date|Deadline|Due date|Due)\s*:\s*(\d{4}-\d{2}-\d{2})\b/i);
      if (m) out.push({ goal_id: goalId, date: m[1], title: heading });
    }
  }
  return out;
}

/** Signal 8: a goal date in GOAL.md within 7 days or already passed. */
export function signalGoalDates(repo, data, now) {
  const nowMs = validDate(now);
  if (nowMs === null) return [];
  const out = [];
  for (const goal of parseGoalDates(data?.files?.['GOAL.md'] ?? data?.goal_text ?? '')) {
    const due = validDate(`${goal.date}T00:00:00Z`);
    if (due === null) continue;
    const daysLeft = Math.ceil((due - nowMs) / DAY_MS);
    if (daysLeft > 7) continue;
    const passed = daysLeft < 0;
    out.push(signal({
      id: `goal-date:${repo}:${goal.goal_id}:${goal.date}`,
      kind: 'goal-date',
      repo,
      subject: `${goal.goal_id.toUpperCase()} date ${goal.date} ${passed ? 'has passed' : `is in ${daysLeft} days`}`,
      severity: passed ? 4 : 3,
      why: passed ? `The goal date ${goal.date} is already passed.` : `The goal date ${goal.date} is within 7 days.`,
      fix_hint: `Open: https://github.com/${repo}/blob/main/GOAL.md#${goal.goal_id}`,
      evidence: { goal_id: goal.goal_id, date: goal.date, days_left: daysLeft, deadline: goal.date },
    }));
  }
  return out;
}

/** Signal 9: an issue with no owner reply for 7 days. */
export function signalStaleIssues(repo, data, now) {
  const out = [];
  for (const issue of data?.issues ?? []) {
    if (issue?.state && issue.state !== 'open') continue;
    const replied = validDate(issue.owner_replied_at);
    const updated = validDate(issue.updated_at);
    const created = validDate(issue.created_at);
    const last = Math.max(replied ?? 0, updated ?? 0, created ?? 0);
    if (last === 0) continue;
    const age = ageDays(now, new Date(last).toISOString());
    if (age === null || age <= 7) continue;
    out.push(signal({
      id: `issue-stale:${repo}#${issue.number}`,
      kind: 'stale-issue',
      repo,
      subject: `Issue #${issue.number} has no owner reply for ${Math.floor(age)} days`,
      severity: 3,
      why: `The issue has no owner reply or activity for ${Math.floor(age)} days.`,
      fix_hint: `Open: https://github.com/${repo}/issues/${issue.number}`,
      evidence: { number: issue.number, title: issue.title ?? '', last_activity_at: new Date(last).toISOString(), age_days: Math.floor(age) },
    }));
  }
  return out;
}

function hasQuickStart(readme) {
  if (typeof readme !== 'string' || !readme.trim()) return false;
  if (!/^#{1,3}\s+(quick start|getting started|run it locally|run locally)\b/im.test(readme)) return false;
  return /```|npm |node |pnpm |yarn |python |bash /i.test(readme);
}

/** Signal 10: a repo with no AGENTS.md or no README quick start. */
export function signalRepoDocs(repo, data) {
  const files = data?.files ?? {};
  const missing = [];
  if (typeof files['AGENTS.md'] !== 'string' || !files['AGENTS.md'].trim()) missing.push('AGENTS.md');
  if (!hasQuickStart(files['README.md'])) missing.push('README quick start');
  if (missing.length === 0) return [];
  return [signal({
    id: `repo-docs:${repo}`,
    kind: 'repo-docs',
    repo,
    subject: `${repo} is missing ${missing.join(' and ')}`,
    severity: 3,
    why: `The repo has no ${missing.join(' and no ')}.`,
    fix_hint: `Open: https://github.com/${repo} and add ${missing.join(' and ')}`,
    evidence: { missing },
  })];
}

export function dedupeAndSort(signals) {
  const map = new Map();
  for (const s of signals ?? []) {
    if (!s?.id) continue;
    const prev = map.get(s.id);
    if (!prev || s.severity > prev.severity) map.set(s.id, s);
  }
  return [...map.values()].sort((a, b) => b.severity - a.severity || byString(a.id, b.id));
}

/** Run all pure signals for one repo snapshot. */
export function scanRepo(repo, data, { now, graph, primaryRepo }) {
  const signals = [
    ...signalCiDefault(repo, data),
    ...signalDependencyPullRequests(repo, data, now),
    ...signalInactivePullRequests(repo, data, now),
    ...signalWorkflowFailures(repo, data, now),
    ...signalSecretsAndSentinel(repo, data),
    ...signalLockfileAdvisories(repo, data),
    ...signalGoalDates(repo, data, now),
    ...signalStaleIssues(repo, data, now),
    ...signalRepoDocs(repo, data),
  ];
  return dedupeAndSort(signals.filter((s) => s.repo === repo || primaryRepo === repo));
}

/** Run all signals across allowed repos, including the shared stale doc signal once. */
export function scanAll(snapshot, { allow, graph = null, now, log = console, scanSeconds = 0 }) {
  const allowed = [];
  const refused = [];
  for (const entry of snapshot?.repos ?? []) {
    const repo = entry?.repo;
    if (!repo || !guardTarget('repo', repo, allow, log)) {
      if (repo) refused.push(repo);
      continue;
    }
    allowed.push(entry);
  }
  const primaryRepo = allowed[0]?.repo ?? null;
  const all = [];
  for (const entry of allowed) {
    all.push(...scanRepo(entry.repo, entry, { now, graph: null, primaryRepo }));
  }
  if (primaryRepo && graph) all.push(...signalStaleDocs(primaryRepo, graph));
  const signals = dedupeAndSort(all);
  return {
    contract: '1',
    generated_at: new Date(now).toISOString(),
    now: new Date(now).toISOString(),
    repos: allowed.map((e) => e.repo),
    refused,
    scan_seconds: Number(scanSeconds.toFixed(3)),
    signals,
  };
}

/** Scan a complete snapshot. Refuses any repo that is not on the allow list. */
export function scanSnapshot(snapshot, opts) {
  return scanAll(snapshot, opts);
}

function readJson(path, label) {
  if (!existsSync(path)) throw new Error(`${label} does not exist: ${path}`);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error(`${label} is not valid JSON: ${path}`);
  }
}

/** Scan a fixture directory: snapshot.json, context-graph.json, allow.json. */
export function scanFixtures(dir, opts = {}) {
  const root = resolve(dir);
  const snapshot = readJson(join(root, 'snapshot.json'), 'radar snapshot');
  const graphPath = join(root, 'context-graph.json');
  const graph = existsSync(graphPath) ? readJson(graphPath, 'context graph') : null;
  const allow = loadAllowList(opts.allowPath ?? join(root, 'allow.json'));
  const now = opts.now ?? snapshot.now ?? new Date().toISOString();
  const start = process.hrtime.bigint();
  const result = scanSnapshot(snapshot, { allow, graph, now, log: opts.log ?? console, scanSeconds: 0 });
  const seconds = Number(process.hrtime.bigint() - start) / 1e9;
  result.scan_seconds = Number(seconds.toFixed(3));
  return result;
}

const SOURCE_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.sh', '.yml', '.yaml', '.md']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'out', 'coverage', 'dist', 'build', 'archive']);
const LIVE_ROOTS = ['src', 'scripts', 'worker/src', 'dashboard/app', 'dashboard/components', 'dashboard/lib'];

function localFileMap(root) {
  const files = {};
  for (const rel of ['AGENTS.md', 'README.md', 'GOAL.md']) {
    const full = join(root, rel);
    if (existsSync(full)) files[rel] = readFileSync(full, 'utf8');
  }
  const walk = (dir, depth = 0) => {
    if (depth > 8) return;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;
      const full = join(dir, entry.name);
      const rel = relative(root, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || rel === 'docs/briefs' || rel.startsWith('test/fixtures')) continue;
        walk(full, depth + 1);
      } else if (entry.isFile() && SOURCE_EXT.has(extname(entry.name))) {
        if (rel.startsWith('test/') || rel.endsWith('.test.js') || rel.endsWith('.test.tsx') || rel === 'docs/briefs') continue;
        try {
          if (statSync(full).size <= 200000) files[rel] = readFileSync(full, 'utf8');
        } catch {
          // ignore unreadable file
        }
      }
    }
  };
  for (const rel of LIVE_ROOTS) walk(join(root, rel));
  return files;
}

async function fetchWorkflowRuns(repo, token) {
  const url = `https://api.github.com/repos/${repo}/actions/runs?per_page=50`;
  try {
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const body = await res.json();
    return (body?.workflow_runs ?? []).map((run) => ({
      workflow: run.name ?? run.workflow_id ?? 'workflow',
      conclusion: run.conclusion,
      at: run.updated_at ?? run.run_started_at ?? run.created_at,
    }));
  } catch {
    return [];
  }
}

/** Live snapshot for the allowed repos: local files plus optional GitHub reads. */
export async function collectLiveSnapshot({ root = process.cwd(), allow, token = '', now = new Date().toISOString(), log = console } = {}) {
  const base = resolve(root);
  const repos = [];
  for (const repo of allow.repos ?? []) {
    const isLocal = repo.toLowerCase() === 'shreyas-tech7/titan-runner';
    const files = isLocal ? localFileMap(base) : {};
    const entry = {
      repo,
      branch: 'main',
      ci: { default_branch_status: 'unknown' },
      pulls: [],
      workflow_runs: [],
      files,
      sentinel_findings: [],
      lockfiles: {},
      issues: [],
    };
    if (token) {
      const client = createGitHubClient({ token, repository: repo });
      try {
        entry.ci.default_branch_status = await client.getCombinedStatus('main');
      } catch (err) {
        log?.warn?.(`radar could not read CI for ${repo}: ${err instanceof Error ? err.message : err}`);
      }
      try {
        const pulls = await client.listOpenPulls();
        entry.pulls = (pulls ?? []).map((pr) => ({
          number: pr.number,
          title: pr.title,
          state: pr.state ?? 'open',
          author: pr.user ?? null,
          labels: pr.labels ?? [],
          created_at: pr.created_at,
          updated_at: pr.updated_at,
          review_requested: Array.isArray(pr.requested_reviewers) ? pr.requested_reviewers.length > 0 : false,
          checks: 'unknown',
        }));
      } catch (err) {
        log?.warn?.(`radar could not read pulls for ${repo}: ${err instanceof Error ? err.message : err}`);
      }
      try {
        const issues = await client.listOpenIssues();
        entry.issues = (issues ?? []).map((issue) => ({
          number: issue.number,
          title: issue.title,
          state: issue.state ?? 'open',
          created_at: issue.created_at,
          updated_at: issue.updated_at,
          owner_replied_at: null,
        }));
      } catch (err) {
        log?.warn?.(`radar could not read issues for ${repo}: ${err instanceof Error ? err.message : err}`);
      }
      entry.workflow_runs = await fetchWorkflowRuns(repo, token);
    }
    repos.push(entry);
  }
  return { contract: '1', now, repos };
}

export async function scanLive(opts = {}) {
  const root = resolve(opts.root ?? process.cwd());
  const allow = opts.allow ?? loadAllowList(opts.allowPath ?? join(root, 'config', 'allow.json'));
  const snapshot = opts.snapshot ?? await collectLiveSnapshot({ root, allow, token: opts.token ?? process.env.GITHUB_TOKEN ?? '', now: opts.now ?? new Date().toISOString(), log: opts.log ?? console });
  const graphPath = opts.graphPath ?? join(root, 'data', 'context-graph.json');
  const graph = typeof opts.graph === 'object' && opts.graph ? opts.graph : (existsSync(graphPath) ? readJson(graphPath, 'context graph') : null);
  const now = opts.now ?? snapshot.now ?? new Date().toISOString();
  const start = process.hrtime.bigint();
  const result = scanSnapshot(snapshot, { allow, graph, now, log: opts.log ?? console, scanSeconds: 0 });
  result.scan_seconds = Number((Number(process.hrtime.bigint() - start) / 1e9).toFixed(3));
  return result;
}

function parseArgs(argv) {
  const opts = { scan: false, json: false, out: null, fixtures: null, root: process.cwd(), now: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--scan') opts.scan = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--fixtures' && argv[i + 1]) opts.fixtures = argv[++i];
    else if (arg === '--root' && argv[i + 1]) opts.root = argv[++i];
    else if (arg === '--now' && argv[i + 1]) opts.now = argv[++i];
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.scan) {
    console.error('radar: give --scan.');
    process.exit(2);
  }
  let result;
  try {
    if (opts.fixtures) {
      result = scanFixtures(opts.fixtures, { now: opts.now ?? undefined });
    } else {
      result = await scanLive({ root: opts.root, now: opts.now ?? undefined });
    }
  } catch (err) {
    console.error(`radar: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  if (opts.out) {
    const out = resolve(opts.out);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  }
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`radar: ${result.signals.length} signal(s) from ${result.repos.length} repo(s) in ${result.scan_seconds}s`);
    for (const s of result.signals) console.log(`${s.severity}\t${s.kind}\t${s.id}\t${s.subject}`);
  }
}

const invokedDirectly = process.argv[1] && /[\\/]radar\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
