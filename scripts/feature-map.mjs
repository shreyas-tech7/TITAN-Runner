#!/usr/bin/env node
/**
 * @file T0 feature map. Scans the repo for the files and symbols of each
 * feature, checks that the proof path exists, and prints a table or JSON.
 *
 *   node scripts/feature-map.mjs
 *   node scripts/feature-map.mjs --json
 *   node scripts/feature-map.mjs --root <dir> --data <file.json>
 *
 * Exit 0 only when every row has a status and an evidence path that exists.
 * A row whose proof cannot run goes to untested with the exact reason.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The features of TITAN-Runner today. Paths are relative to the repo root. */
export const FEATURES = [
  {
    id: 'pulse-loop',
    name: 'Pulse loop',
    what: 'Runs one pulse: opens state, reconciles, syncs issues, claims tasks, plans, runs steps, verifies, delivers, and writes state.',
    code: [
      { path: 'src/engine/pulse.js', symbol: 'runPulse' },
      { path: 'src/pulse.js', symbol: 'runPulse' },
      { path: '.github/workflows/titan-pulse.yml', symbol: 'titan-pulse' },
    ],
    proof: { path: 'test/pulse-integration.test.js', kind: 'test' },
  },
  {
    id: 'morning-brief',
    name: 'Morning Operational Brief',
    what: 'Builds the daily brief from weather, calendar, task counts, key health, research, and pulse health. It runs at 07:30 America/Chicago when a channel is connected. The dashboard card can generate it and send it to channels.',
    code: [
      { path: 'worker/src/schedules.js', symbol: 'generateDailyBrief' },
      { path: 'worker/src/routes.js', symbol: 'handleGetBrief' },
      { path: 'dashboard/components/BriefCard.tsx', symbol: 'BriefCard' },
    ],
    proof: {
      path: 'worker/test/assistant-schedules-mcp-oauth.test.mjs',
      kind: 'test',
      requires: ['worker/node_modules'],
    },
  },
  {
    id: 'pages-dashboard',
    name: 'Pages dashboard',
    what: 'Static Next.js export on GitHub Pages. Shows the assistant home, the Systems Deck, the task queue, runs, provider health, the Ops panels, and the Morning Operational Brief card.',
    code: [
      { path: 'dashboard/app/page.tsx', symbol: 'DashboardPage' },
      { path: 'dashboard/lib/opsView.ts', symbol: 'healthRows' },
      { path: 'dashboard/lib/workerApi.ts', symbol: 'fetchDailyBrief' },
    ],
    proof: {
      path: 'dashboard/test/core.test.ts',
      kind: 'test',
      requires: ['dashboard/node_modules'],
    },
  },
  {
    id: 'issue-to-task',
    name: 'Issue to task path',
    what: 'Reads open titan-task Issues from authorized authors, parses the titan-task-v1 YAML block, checks duplicates, and adds tasks. The Worker also mirrors trusted titan-task Issues into its own D1 queue and dispatches them to GitHub Actions.',
    code: [
      { path: 'src/issueSync.js', symbol: 'syncIssuesIntoTasks' },
      { path: 'worker/src/tasks.js', symbol: 'mirrorGithubIssues' },
    ],
    proof: { path: 'test/issue-sync.test.js', kind: 'test' },
  },
  {
    id: 'judge-workflow',
    name: 'Judge workflow',
    what: 'Runs the strict pull request judge from a free model family that is not Freebuff. It reads a PR URL and a rubric, refuses a repo that is not public or not owned, posts one comment with each check, the score, the model and the family, and never edits code. Tests use a local stub provider. No live provider run yet.',
    code: [
      { path: '.github/workflows/judge.yml', symbol: 'Run the judge' },
      { path: 'scripts/pr_judge.py', symbol: 'def main' },
    ],
    proof: { path: 'test/pr-judge.test.js', kind: 'test' },
  },
  {
    id: 'deploy-path',
    name: 'Deploy path',
    what: 'Deploys the Worker to Cloudflare on worker/** pushes after D1 migrations and a vault key check, and deploys the dashboard static export to GitHub Pages after the public personal-data check. Latest Pages run succeeded on 2026-12-20. The Worker at /version reports commit f53471cf, built 2026-12-11.',
    code: [
      { path: '.github/workflows/worker-deploy.yml', symbol: 'wrangler deploy' },
      { path: '.github/workflows/pages-deploy.yml', symbol: 'deploy-pages' },
    ],
    proof: { path: 'test/workflows.test.js', kind: 'test' },
  },
  {
    id: 'notification-path',
    name: 'Notification path',
    what: 'Records events in D1 and sends them through notify rules to Telegram, Discord, Slack, ntfy, and outbound webhook connections. It applies severity, quiet hours, and dedupe. It also opens and closes GitHub alert Issues for down hosts.',
    code: [
      { path: 'worker/src/connectors/notifyRouter.js', symbol: 'routeEvents' },
      { path: 'worker/src/notify.js', symbol: 'emitEvent' },
    ],
    proof: {
      path: 'worker/test/telegram-router-mcp.test.mjs',
      kind: 'test',
      requires: ['worker/node_modules'],
    },
  },
  {
    id: 'safety-wall',
    name: 'Safety and privacy wall',
    what: 'Keeps every acting path off by default, reads one allow list for repos, labels, senders and targets, checks the owner account and allowed label, scans log fixtures for personal data, and denies protected paths and branches.',
    code: [
      { path: 'src/security/allowlist.js', symbol: 'guardTarget' },
      { path: 'src/security/switches.js', symbol: 'isSwitchOn' },
      { path: 'scripts/check-log-privacy.mjs', symbol: 'scanLogText' },
      { path: 'worker/src/lib/allow.js', symbol: 'isAllowedIssue' },
    ],
    proof: { path: 'test/safety-wall.test.js', kind: 'test' },
  },
  {
    id: 'context-graph',
    name: 'Context graph',
    what: 'Builds a deterministic graph of allowed repos, open issues, open PRs, docs, decisions and goals into data/context-graph.json. It checks freshness, answers read-only queries and shows a Context panel on the dashboard.',
    code: [
      { path: 'scripts/context-graph.mjs', symbol: 'buildContextGraph' },
      { path: 'scripts/context-query.mjs', symbol: 'queryAbout' },
      { path: 'dashboard/components/ContextPanel.tsx', symbol: 'ContextPanel' },
      { path: 'dashboard/lib/contextView.ts', symbol: 'topConnected' },
    ],
    proof: { path: 'test/context-graph.test.js', kind: 'test' },
  },
  {
    id: 'safety-rules-reviewer',
    name: 'Safety rules and Reviewer Gate',
    what: 'Classifies every action, applies the safety rules and the autonomy level, and asks a model to judge actions that are not obviously safe. It gates every GitHub write.',
    code: [
      { path: 'src/policy/engine.js', symbol: 'decide' },
      { path: 'src/reviewer/reviewer.js', symbol: 'reviewAction' },
    ],
    proof: { path: 'test/policy-engine.test.js', kind: 'test' },
  },
  {
    id: 'provider-canary',
    name: 'Provider canary',
    what: 'Runs nightly and by hand. Sends one fixed task to each provider of the catalog, records healthy, degraded, down, or not_configured, and writes state/ops/health.json for the router and the Ops page.',
    code: [
      { path: 'scripts/ops-canary.mjs', symbol: 'runCanary' },
      { path: '.github/workflows/ops-canary.yml', symbol: 'ops-canary' },
    ],
    proof: { path: 'test/ops-canary.test.js', kind: 'test' },
  },
  {
    id: 'radar-scan',
    name: 'Radar scan',
    what: 'Scans allowed repos for 10 signal kinds, scores 20 planted fixture problems with at least 18 true positives and at most 2 false alarms, builds the daily brief with top 5 items and 3 that can wait, runs a scheduled brief workflow and shows a Today panel on the dashboard.',
    code: [
      { path: 'scripts/radar.mjs', symbol: 'scanAll' },
      { path: 'scripts/brief.mjs', symbol: 'buildBrief' },
      { path: '.github/workflows/brief.yml', symbol: 'Morning brief' },
      { path: 'dashboard/components/TodayPanel.tsx', symbol: 'TodayPanel' },
    ],
    proof: { path: 'test/radar-brief.test.js', kind: 'test' },
  },
  {
    id: 'task-intake',
    name: 'Task intake from issues',
    what: 'Reads one issue with the label buffy:task from projects-hq, checks the owner list, the repo allow list, the required fields and private data, ignores PRs, drafts, closed issues and edits with no title change, and updates one stable queue. The brief lists queued and refused tasks. The fetch path is read only and stays off by default.',
    code: [
      { path: 'scripts/intake.mjs', symbol: 'evaluateIssue' },
      { path: 'scripts/intake-fetch.mjs', symbol: 'fetchIssues' },
      { path: 'scripts/check-intake.mjs', symbol: 'runIntakeCheck' },
      { path: 'scripts/brief.mjs', symbol: 'queuedForBrief' },
    ],
    proof: { path: 'test/intake.test.js', kind: 'test' },
  },
  {
    id: 'system-memory',
    name: 'System memory (lessons)',
    what: 'Stores lessons from failed or slow sub-agent tasks in D1 system_memory, writes an audit row, prepends lessons to new task briefs, and shows them in the dashboard. The 6-hour meta-agent queues the analysis tasks.',
    code: [
      { path: 'worker/src/legacy.js', symbol: 'handleInternalSystemMemory' },
      { path: 'worker/src/meta-agent.js', symbol: 'runMetaAgent' },
      { path: 'scripts/run-subagent-task.mjs', symbol: 'maybeRecordSystemMemory' },
    ],
    proof: {
      path: 'worker/test/telegram-router-mcp.test.mjs',
      kind: 'test',
      requires: ['worker/node_modules'],
    },
    declared: {
      status: 'untested',
      reason: 'No test calls POST /internal/system-memory or runMetaAgent. Only the titan_lessons read is tested.',
    },
  },
];

const STATUSES = new Set(['works', 'broken', 'untested']);

function isFile(root, rel) {
  const full = join(root, rel);
  return existsSync(full) && statSync(full).isFile();
}

function isPath(root, rel) {
  return existsSync(join(root, rel));
}

function hasSymbol(root, rel, symbol) {
  if (!symbol) return true;
  return readFileSync(join(root, rel), 'utf8').includes(symbol);
}

/**
 * Scan the repo for the rows and compute each status.
 * @param {Array<object>} features
 * @param {string} root
 */
export function buildMap(features, root) {
  const errors = [];
  const rows = features.map((feature) => {
    let status = 'works';
    let reason = null;

    const proofPath = feature.proof?.path;
    if (!proofPath || !isFile(root, proofPath)) {
      errors.push(`${feature.id}: evidence path does not exist: ${proofPath ?? '(none)'}`);
      status = 'untested';
      reason = `proof cannot run: evidence path does not exist: ${proofPath ?? '(none)'}`;
    } else if (feature.declared) {
      status = feature.declared.status;
      reason = feature.declared.reason ?? null;
    } else {
      for (const item of feature.code ?? []) {
        if (!isFile(root, item.path)) {
          status = 'broken';
          reason = `code file does not exist: ${item.path}`;
          break;
        }
        if (!hasSymbol(root, item.path, item.symbol)) {
          status = 'broken';
          reason = `code symbol is not in the file: ${item.path} (${item.symbol})`;
          break;
        }
      }
      if (status === 'works') {
        const missing = (feature.proof.requires ?? []).find((rel) => !isPath(root, rel));
        if (missing) {
          status = 'untested';
          reason = `proof cannot run: missing ${missing}`;
        }
      }
    }

    if (!STATUSES.has(status)) {
      errors.push(`${feature.id}: status is not works, broken, or untested: ${String(status)}`);
      status = 'untested';
      reason = 'missing status';
    }
    return {
      id: feature.id,
      name: feature.name,
      what: feature.what,
      code: feature.code ?? [],
      proof: feature.proof ?? null,
      status,
      reason,
    };
  });

  const counts = {
    total: rows.length,
    works: rows.filter((r) => r.status === 'works').length,
    broken: rows.filter((r) => r.status === 'broken').length,
    untested: rows.filter((r) => r.status === 'untested').length,
  };
  const ok =
    errors.length === 0 &&
    rows.every((r) => STATUSES.has(r.status) && r.proof?.path && isFile(root, r.proof.path));
  return { ok, rows, counts, errors };
}

function parseArgs(argv) {
  const out = { json: false, root: process.cwd(), data: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--json') out.json = true;
    else if (argv[i] === '--root' && argv[i + 1]) out.root = resolve(argv[(i += 1)]);
    else if (argv[i] === '--data' && argv[i + 1]) out.data = resolve(argv[(i += 1)]);
  }
  return out;
}

function printTable(result) {
  const widths = {
    status: Math.max(6, ...result.rows.map((r) => r.status.length)),
    name: Math.max(5, ...result.rows.map((r) => r.name.length)),
    proof: Math.max(8, ...result.rows.map((r) => (r.proof?.path ?? '-').length)),
  };
  console.log(
    `${'STATUS'.padEnd(widths.status)}  ${'FEATURE'.padEnd(widths.name)}  ${'EVIDENCE'.padEnd(widths.proof)}  NOTES`,
  );
  for (const row of result.rows) {
    const notes = row.reason ?? (row.status === 'works' ? '' : '');
    console.log(
      `${row.status.padEnd(widths.status)}  ${row.name.padEnd(widths.name)}  ${(row.proof?.path ?? '-').padEnd(widths.proof)}  ${notes}`,
    );
  }
  console.log(
    `Counts: total ${result.counts.total}, works ${result.counts.works}, broken ${result.counts.broken}, untested ${result.counts.untested}`,
  );
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const features = args.data ? JSON.parse(readFileSync(args.data, 'utf8')) : FEATURES;
  const result = buildMap(features, args.root);
  if (args.json) console.log(JSON.stringify(result, null, 2));
  else printTable(result);
  for (const err of result.errors) console.error(`feature-map: ${err}`);
  process.exit(result.ok ? 0 : 1);
}

const invokedDirectly = process.argv[1] && /feature-map\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
