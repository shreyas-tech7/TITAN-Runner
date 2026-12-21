#!/usr/bin/env node
/**
 * @file T3 morning brief. Reads the radar scan and the context graph and writes the daily brief.
 *
 *   node scripts/brief.mjs --build [--json] [--out <path>] [--now <iso>] [--radar <path>] [--graph <path>]
 *
 * The brief has top 5 items, 3 items that can wait, one repo per item and one next command or link per item.
 * Every item must have evidence. The markdown file is capped at 40 lines.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { queryAbout } from './context-query.mjs';

export const DEFAULT_RADAR = join('data', 'radar.json');
export const DEFAULT_GRAPH = join('data', 'context-graph.json');
export const DEFAULT_OUT = join('data', 'brief.json');
export const BRIEF_DIR = join('docs', 'briefs');
export const MAX_LINES = 40;

function byString(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function readJson(path, label) {
  if (!existsSync(path)) throw new Error(`${label} does not exist: ${path}`);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error(`${label} is not valid JSON: ${path}`);
  }
}

function hasEvidence(signal) {
  if (!signal || signal.evidence === undefined || signal.evidence === null) return false;
  if (typeof signal.evidence === 'string') return signal.evidence.trim().length > 0;
  if (typeof signal.evidence === 'object') return Object.keys(signal.evidence).length > 0;
  return false;
}

/** Days until a deadline from the signal evidence. Null when no deadline exists. */
export function deadlineDays(signal, now) {
  const raw = signal?.evidence?.deadline ?? signal?.evidence?.date ?? null;
  if (!raw) return null;
  const text = /^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? `${raw}T00:00:00Z` : String(raw);
  const due = Date.parse(text);
  const n = Date.parse(now);
  if (!Number.isFinite(due) || !Number.isFinite(n)) return null;
  return (due - n) / (24 * 60 * 60 * 1000);
}

/** Rank by severity high to low, then by deadline closeness, then by id. */
export function rankSignals(signals, now) {
  return [...(signals ?? [])]
    .filter((s) => s?.id && hasEvidence(s))
    .sort((a, b) => {
      if (b.severity !== a.severity) return b.severity - a.severity;
      const ad = deadlineDays(a, now);
      const bd = deadlineDays(b, now);
      if (ad !== null || bd !== null) {
        if (ad === null) return 1;
        if (bd === null) return -1;
        if (ad !== bd) return ad - bd;
      }
      return byString(a.id, b.id);
    });
}

function itemFromSignal(signal, now, graph) {
  const directNode = signal.evidence?.node_id
    ? (graph?.nodes ?? []).find((node) => node.id === signal.evidence.node_id)
    : null;
  const related = directNode ? [directNode] : queryAbout(graph, signal.subject).slice(0, 1);
  const context = related[0] ? { node_id: related[0].id, title: related[0].title } : null;
  return {
    id: signal.id,
    kind: signal.kind,
    repo: signal.repo,
    subject: signal.subject,
    severity: signal.severity,
    why: signal.why,
    next: signal.fix_hint,
    evidence: signal.evidence,
    deadline_days: deadlineDays(signal, now),
    context,
  };
}

/** Build the brief object from radar output, context graph and a time. */
export function buildBrief({ radar, graph, now = new Date().toISOString() }) {
  if (!radar || !Array.isArray(radar.signals)) throw new Error('radar scan has no signals array');
  if (!graph || !Array.isArray(graph.nodes)) throw new Error('context graph has no nodes array');
  const ranked = rankSignals(radar.signals, now);
  const top = ranked.slice(0, 5).map((s) => itemFromSignal(s, now, graph));
  const wait = ranked.slice(5, 8).map((s) => itemFromSignal(s, now, graph));
  const date = new Date(now).toISOString().slice(0, 10);
  const scanSeconds = Number.isFinite(Number(radar.scan_seconds)) ? Number(radar.scan_seconds) : 0;
  return {
    contract: '1',
    built_at: new Date(now).toISOString(),
    now: new Date(now).toISOString(),
    date,
    scan_seconds: scanSeconds,
    counts: { signals: radar.signals.length, ranked: ranked.length, top: top.length, wait: wait.length },
    top,
    wait,
  };
}

/** Render the markdown brief. It is capped at 40 lines. */
export function renderBriefMarkdown(brief, graph = null) {
  const lines = [];
  lines.push(`# Morning brief for ${brief.date}`);
  lines.push(`Built at ${brief.built_at}. Scan time: ${brief.scan_seconds}s. Signals: ${brief.counts.signals}.`);
  if (graph?.sha256) lines.push(`Context graph: ${graph.sha256.slice(0, 12)}.`);
  lines.push('');
  lines.push('## Top 5');
  if (brief.top.length === 0) lines.push('No item needs attention today.');
  brief.top.forEach((item, i) => {
    lines.push(`${i + 1}. [S${item.severity}] ${item.subject}. Why: ${item.why} Repo: ${item.repo}. Next: ${item.next} Evidence: ${JSON.stringify(item.evidence)}`);
  });
  lines.push('');
  lines.push('## Can wait');
  if (brief.wait.length === 0) lines.push('Nothing else is queued.');
  brief.wait.forEach((item, i) => {
    lines.push(`${i + 1}. [S${item.severity}] ${item.subject}. Repo: ${item.repo}. Next: ${item.next} Evidence: ${JSON.stringify(item.evidence)}`);
  });
  if (lines.length > MAX_LINES) {
    return `${lines.slice(0, MAX_LINES - 1).join('\n')}\n`;
  }
  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const opts = { build: false, json: false, out: null, now: null, radar: null, graph: null, root: process.cwd(), briefDir: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--build') opts.build = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--now' && argv[i + 1]) opts.now = argv[++i];
    else if (arg === '--radar' && argv[i + 1]) opts.radar = argv[++i];
    else if (arg === '--graph' && argv[i + 1]) opts.graph = argv[++i];
    else if (arg === '--root' && argv[i + 1]) opts.root = argv[++i];
    else if (arg === '--brief-dir' && argv[i + 1]) opts.briefDir = argv[++i];
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.build && !opts.json) {
    console.error('brief: give --build or --json.');
    process.exit(2);
  }
  const root = resolve(opts.root);
  let radar;
  let graph;
  let brief;
  try {
    radar = readJson(opts.radar ? resolve(opts.radar) : join(root, DEFAULT_RADAR), 'radar scan');
    graph = readJson(opts.graph ? resolve(opts.graph) : join(root, DEFAULT_GRAPH), 'context graph');
    brief = buildBrief({ radar, graph, now: opts.now ?? new Date().toISOString() });
  } catch (err) {
    console.error(`brief: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  const markdown = renderBriefMarkdown(brief, graph);
  if (opts.build) {
    const out = opts.out ? resolve(opts.out) : join(root, DEFAULT_OUT);
    const briefDir = opts.briefDir ? resolve(opts.briefDir) : join(root, BRIEF_DIR);
    mkdirSync(dirname(out), { recursive: true });
    mkdirSync(briefDir, { recursive: true });
    writeFileSync(out, `${JSON.stringify(brief, null, 2)}\n`);
    const mdPath = join(briefDir, `${brief.date}.md`);
    writeFileSync(mdPath, markdown);
    if (!opts.json) console.log(`brief: wrote ${out} and ${mdPath} (${markdown.trimEnd().split('\n').length} lines, top ${brief.top.length}, wait ${brief.wait.length})`);
  }
  if (opts.json) console.log(JSON.stringify(brief, null, 2));
}

const invokedDirectly = process.argv[1] && /[\\/]brief\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
