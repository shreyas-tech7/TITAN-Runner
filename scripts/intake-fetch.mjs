#!/usr/bin/env node
/**
 * @file T4 read path for task intake. Reads open issues with the label
 * `buffy:task` from projects-hq and calls the parser. Reads only.
 *
 *   node scripts/intake-fetch.mjs [--dry-run] [--no-dry-run] [--repos <csv>]
 *                                 [--payload-out <path>] [--out <path>]
 *
 * The switch TITAN_ENABLE_TASK_INTAKE defaults off. With no switch, no token or
 * no access the script prints one line, writes nothing and exits 0.
 * Dry run is the default. It writes the payload file and calls the parser
 * without --push. With --no-dry-run it asks the parser to write the queue.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isSwitchOn } from '../src/security/switches.js';

export const TASK_INTAKE_SWITCH = 'TITAN_ENABLE_TASK_INTAKE';
export const DEFAULT_REPOS = 'shreyas-tech7/projects-hq';
export const DEFAULT_LABEL = 'buffy:task';
const INTAKE_SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), 'intake.mjs');
const API_BASE = 'https://api.github.com';

export function parseRepos(value = DEFAULT_REPOS) {
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Read open issues with the task label. Never sends a write method. */
export async function fetchIssues({ repos, token, label = DEFAULT_LABEL, fetchImpl = globalThis.fetch, apiBase = API_BASE } = {}) {
  const issues = [];
  for (const repo of repos ?? []) {
    let res;
    try {
      res = await fetchImpl(`${apiBase}/repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=100`, {
        method: 'GET',
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
        },
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      return { ok: false, reason: `no access to ${repo}`, issues: [] };
    }
    if (!res.ok) return { ok: false, reason: `no access to ${repo}`, status: res.status, issues: [] };
    let rows;
    try {
      rows = await res.json();
    } catch {
      return { ok: false, reason: `invalid response from ${repo}`, issues: [] };
    }
    if (!Array.isArray(rows)) return { ok: false, reason: `invalid response from ${repo}`, issues: [] };
    for (const row of rows) issues.push(row);
  }
  return { ok: true, reason: null, issues };
}

function parseArgs(argv) {
  const opts = {
    dryRun: true,
    repos: DEFAULT_REPOS,
    payloadOut: join(tmpdir(), 'titan-intake-payload.json'),
    out: null,
    root: process.cwd(),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--no-dry-run') opts.dryRun = false;
    else if (arg === '--repos' && argv[i + 1]) opts.repos = argv[++i];
    else if (arg === '--payload-out' && argv[i + 1]) opts.payloadOut = argv[++i];
    else if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--root' && argv[i + 1]) opts.root = argv[++i];
  }
  return opts;
}

/** Run the fetch path with injectable env and fetch for tests. */
export async function runIntakeFetch({ argv = [], env = process.env, fetchImpl = globalThis.fetch, spawn = spawnSync } = {}) {
  const opts = parseArgs(argv);
  if (!isSwitchOn(env, TASK_INTAKE_SWITCH)) {
    return { code: 0, wrote: false, message: `intake-fetch: ${TASK_INTAKE_SWITCH} is off. No fetch. Nothing written.` };
  }
  const token = (env.GITHUB_TOKEN ?? '').trim();
  if (!token) {
    return { code: 0, wrote: false, message: 'intake-fetch: GITHUB_TOKEN is not set. No access. Nothing written.' };
  }
  const repos = parseRepos(opts.repos);
  if (repos.length === 0) {
    return { code: 0, wrote: false, message: 'intake-fetch: no repo named with --repos. Nothing written.' };
  }
  const fetched = await fetchIssues({ repos, token, fetchImpl });
  if (!fetched.ok) {
    return { code: 0, wrote: false, message: `intake-fetch: ${fetched.reason}. Nothing written.` };
  }
  const payloadPath = resolve(opts.payloadOut);
  try {
    mkdirSync(dirname(payloadPath), { recursive: true });
    writeFileSync(payloadPath, `${JSON.stringify(fetched.issues, null, 2)}\n`);
  } catch {
    return { code: 0, wrote: false, message: 'intake-fetch: could not write the payload file. Nothing written.' };
  }
  const root = resolve(opts.root);
  const parserArgs = [INTAKE_SCRIPT, '--payload', payloadPath, '--root', root];
  if (opts.out) parserArgs.push('--out', resolve(opts.out));
  if (!opts.dryRun) parserArgs.push('--push');
  const run = spawn(process.execPath, parserArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (run.status !== 0) {
    return { code: 1, wrote: true, payloadPath, message: `intake-fetch: parser failed: ${(run.stderr || run.stdout || '').trim().slice(0, 200)}` };
  }
  return {
    code: 0,
    wrote: true,
    payloadPath,
    dryRun: opts.dryRun,
    issues: fetched.issues.length,
    message: `intake-fetch: read ${fetched.issues.length} issue(s), wrote ${payloadPath}, ran parser in ${opts.dryRun ? 'dry-run' : 'push'} mode.`,
  };
}

async function main() {
  const result = await runIntakeFetch({ argv: process.argv.slice(2), env: process.env, fetchImpl: globalThis.fetch, spawn: spawnSync });
  if (result.code === 0) console.log(result.message);
  else console.error(result.message);
  process.exit(result.code);
}

const invokedDirectly = process.argv[1] && /[\\/]intake-fetch\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
