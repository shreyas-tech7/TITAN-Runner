#!/usr/bin/env node
/**
 * @file T2 context graph builder.
 *
 *   node scripts/context-graph.mjs --build [--out <path>]
 *   node scripts/context-graph.mjs --json
 *   node scripts/context-graph.mjs --check [--out <path>]
 *
 * The builder reads local inputs (config/allow.json, DECISIONS.md, GOAL.md and
 * docs/**\/*.md). When GITHUB_TOKEN is set, it also reads open issues and open
 * pull requests through the existing GitHub client. It needs no token for the
 * local part. The token never reaches the graph file.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { createGitHubClient } from '../src/github.js';
import { loadAllowList, guardTarget, ALLOW_PATH } from '../src/security/allowlist.js';
import { PII_RULES } from '../src/lib/pii.js';
import { redactString } from '../src/lib/redact.js';
import { scanLogText } from './check-log-privacy.mjs';

export const GRAPH_CONTRACT = '1';
export const NODE_TYPES = Object.freeze(['repo', 'issue', 'pr', 'doc', 'decision', 'goal', 'project']);
export const EDGE_TYPES = Object.freeze(['mentions', 'depends_on', 'blocks', 'decided_by', 'belongs_to', 'supersedes']);
export const DEFAULT_OUT = join('data', 'context-graph.json');
const REDACTED = '[REDACTED]';

function byString(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isoOr(value, fallback) {
  const text = typeof value === 'string' ? value : '';
  return Number.isFinite(Date.parse(text)) ? new Date(Date.parse(text)).toISOString() : fallback;
}

function fileTime(root, rel) {
  try {
    return statSync(join(root, rel)).mtime.toISOString();
  } catch {
    return null;
  }
}

/** Remove secrets, email addresses, phone numbers and long card or id runs from graph text. */
export function sanitizeText(value) {
  if (value === null || value === undefined) return '';
  let out = String(redactString(String(value)));
  for (const rule of PII_RULES) {
    rule.pattern.lastIndex = 0;
    out = out.replace(rule.pattern, REDACTED);
  }
  // A client or customer label names a private party. Mask the value that follows it.
  out = out.replace(/\b(?:client|customer|account)(?:\s+name)?\s*[:=]\s*[^\n.;]{2,80}/gi, (m) => `${m.split(/[:=]/)[0].trim()}: ${REDACTED}`);
  out = out.replace(/\bfor\s+(?:client|customer)\s+[A-Z][^\n.;]{1,60}/g, (m) => `${m.split(/\s+/).slice(0, 2).join(' ')} ${REDACTED}`);
  return out.replace(/\s+/g, ' ').trim();
}

function trimText(value, max) {
  const text = sanitizeText(value);
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

function firstHeading(markdown, fallback) {
  for (const line of markdown.split('\n')) {
    const m = line.match(/^#\s+(.+)$/);
    if (m) return trimText(m[1], 160);
  }
  return fallback;
}

function firstSummary(markdown) {
  let inFence = false;
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !line) continue;
    if (/^(#|\||>|[-*+]\s|\d+[.)]\s|---)/.test(line)) continue;
    return trimText(line.replace(/[*_`]+/g, ''), 360);
  }
  return '';
}

function walkMarkdown(dir, root, out = []) {
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries.sort((a, b) => byString(a.name, b.name))) {
    const full = join(dir, entry.name);
    const rel = relative(root, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      if (rel === 'docs/briefs') continue;
      walkMarkdown(full, root, out);
    } else if (entry.isFile() && entry.name.endsWith('.md')) out.push(rel);
  }
  return out;
}

/** Local input files, sorted. */
export function localInputFiles(root) {
  const files = [];
  for (const rel of ['config/allow.json', 'DECISIONS.md', 'GOAL.md']) {
    if (existsSync(join(root, rel))) files.push(rel);
  }
  files.push(...walkMarkdown(join(root, 'docs'), root));
  return [...new Set(files)].sort();
}

function parseGoals(root, text, updatedAt) {
  const goals = [];
  const parts = text.split(/^##\s+/m).slice(1);
  for (const part of parts) {
    const lines = part.split('\n');
    const heading = lines[0].trim();
    const m = heading.match(/^(T\d+)\b[:\s-]*(.*)$/i);
    if (!m) continue;
    const id = m[1].toLowerCase();
    const title = trimText(m[2] || heading, 160);
    const goalLine = lines.find((line) => /^Goal:/i.test(line.trim()));
    goals.push({
      node: {
        id: `goal:${id}`,
        type: 'goal',
        title: `${m[1].toUpperCase()}: ${title}`.trim(),
        summary: trimText(goalLine ? goalLine.replace(/^Goal:\s*/i, '') : firstSummary(part), 360),
        text: trimText(part, 1500),
        path: 'GOAL.md',
        updated_at: updatedAt,
      },
      text: part,
    });
  }
  return goals;
}

function parseDecisions(root, text, updatedAt) {
  const decisions = [];
  const detailRe = /^##\s+(D-\d+):\s*(.+)$/gim;
  const matches = [...text.matchAll(detailRe)];
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    const id = match[1].toUpperCase();
    const start = match.index ?? 0;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    const section = text.slice(start, end).split(/^##\s+Build log/m)[0];
    const decisionLine = section.split('\n').find((line) => /^-\s*Decision:/i.test(line.trim()));
    decisions.push({
      node: {
        id: `decision:${id}`,
        type: 'decision',
        title: `${id}: ${trimText(match[2], 160)}`,
        summary: trimText(decisionLine ? decisionLine.replace(/^-\s*Decision:\s*/i, '') : firstSummary(section), 360),
        text: trimText(section, 1500),
        path: 'DECISIONS.md',
        updated_at: updatedAt,
      },
      text: section,
    });
  }
  const buildStart = text.search(/^##\s+Build log\s*$/m);
  if (buildStart >= 0) {
    const section = text.slice(buildStart);
    for (const line of section.split('\n')) {
      if (!/^\|/.test(line.trim())) continue;
      const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      if (cells.length < 4) continue;
      if (/^---/.test(cells[0]) || /^date$/i.test(cells[0])) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cells[0])) continue;
      const [date, milestone, decision, why] = cells;
      const digest = createHash('sha256').update(`${date}|${milestone}|${decision}`).digest('hex').slice(0, 12);
      const textRow = `${decision}\n${why}`;
      decisions.push({
        node: {
          id: `decision:build-${digest}`,
          type: 'decision',
          title: trimText(decision, 180),
          summary: trimText(why, 360),
          text: trimText(textRow, 1500),
          path: 'DECISIONS.md',
          metric: milestone,
          updated_at: updatedAt,
        },
        text: textRow,
        milestone,
        buildRow: true,
      });
    }
  }
  return decisions;
}

function parseDocs(root, files) {
  const docs = [];
  for (const rel of files) {
    const text = readFileSync(join(root, rel), 'utf8');
    docs.push({
      node: {
        id: `doc:${rel}`,
        type: 'doc',
        title: firstHeading(text, basename(rel)),
        summary: firstSummary(text),
        text: trimText(text, 1500),
        path: rel,
        updated_at: fileTime(root, rel),
      },
      text,
    });
  }
  return docs;
}

/**
 * Filter requested repos through the allow list reader. An unlisted repo gets
 * one log line and is refused.
 * @param {string[]|null|undefined} requested
 * @param {ReturnType<typeof loadAllowList>} allow
 * @param {{ warn?: Function }} [log]
 * @returns {string[]}
 */
export function resolveAllowedRepos(requested, allow, log = console) {
  const list = requested && requested.length > 0 ? requested : [...allow.repos];
  const out = [];
  for (const repo of list) {
    if (!guardTarget('repo', repo, allow, log)) {
      throw new Error(`repo is not on the allow list: ${repo}`);
    }
    out.push(repo);
  }
  return [...new Set(out)].sort(byString);
}

function addNode(map, node) {
  if (!node?.id || !NODE_TYPES.includes(node.type)) return;
  map.set(node.id, node);
}

function addEdge(map, edges, from, to, type) {
  if (!from || !to || from === to || !EDGE_TYPES.includes(type)) return;
  edges.set(`${from}|${to}|${type}`, { from, to, type });
}

function detectReferences(textById, nodesById, edges, lookups) {
  const needles = [];
  for (const node of nodesById.values()) {
    if (node.type === 'project' || node.type === 'repo') continue;
    const list = [node.id];
    if (node.type === 'doc' && node.path) list.push(node.path);
    if (node.type === 'decision' && node.id.startsWith('decision:D-')) list.push(node.id.slice('decision:'.length));
    if (node.type === 'issue' || node.type === 'pr') {
      const m = node.id.match(/#(\d+)$/);
      if (m) list.push(`#${m[1]}`);
    }
    needles.push({ id: node.id, list: [...new Set(list)].filter((x) => x.length >= 3) });
  }
  for (const [sourceId, text] of textById) {
    const source = nodesById.get(sourceId);
    if (!source || !['doc', 'decision', 'goal', 'issue', 'pr'].includes(source.type)) continue;
    for (const target of needles) {
      if (target.id === sourceId) continue;
      if (target.list.some((needle) => text.includes(needle))) addEdge(edges, edges, sourceId, target.id, 'mentions');
    }
    for (const m of text.matchAll(/\bdepends on\s+(docs\/[\w./-]+\.md|D-\d+)\b/gi)) {
      const token = m[1];
      const id = token.toLowerCase().endsWith('.md') ? `doc:${token}` : `decision:${token.toUpperCase()}`;
      if (nodesById.has(id)) addEdge(edges, edges, sourceId, id, 'depends_on');
    }
    for (const m of text.matchAll(/\bblocks\s+(docs\/[\w./-]+\.md|D-\d+)\b/gi)) {
      const token = m[1];
      const id = token.toLowerCase().endsWith('.md') ? `doc:${token}` : `decision:${token.toUpperCase()}`;
      if (nodesById.has(id)) addEdge(edges, edges, sourceId, id, 'blocks');
    }
    const repoSlug = lookups.repoByNodeId.get(sourceId);
    if (repoSlug) {
      for (const m of text.matchAll(/\bblocks\s+#(\d+)/gi)) {
        const id = `issue:${repoSlug}#${m[1]}`;
        if (nodesById.has(id)) addEdge(edges, edges, sourceId, id, 'blocks');
      }
      for (const m of text.matchAll(/\bdepends on\s+#(\d+)/gi)) {
        const id = `issue:${repoSlug}#${m[1]}`;
        if (nodesById.has(id)) addEdge(edges, edges, sourceId, id, 'depends_on');
      }
    }
  }
}

/**
 * Build the graph in memory.
 * @param {object} [opts]
 */
export async function buildContextGraph(opts = {}) {
  const root = resolve(opts.root ?? process.cwd());
  const allow = opts.allow ?? loadAllowList(opts.allowPath ?? join(root, 'config', 'allow.json'));
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? console;
  const token = opts.token ?? process.env.GITHUB_TOKEN ?? '';
  const includeGitHub = opts.includeGitHub ?? Boolean(token);
  const makeClient = opts.makeClient ?? ((repo) => createGitHubClient({ token, repository: repo }));
  const repos = resolveAllowedRepos(opts.repos, allow, log);
  const builtAt = now().toISOString();
  const sources = new Set(['config/allow.json', ...localInputFiles(root)]);
  const nodes = new Map();
  const edgeMap = new Map();
  const textById = new Map();
  const repoByNodeId = new Map();

  const projectId = 'project:titan-runner';
  addNode(nodes, { id: projectId, type: 'project', title: 'TITAN-Runner', summary: 'The public TITAN-Runner project.' });
  for (const repo of repos) {
    const repoId = `repo:${repo}`;
    repoByNodeId.set(repoId, repo);
    addNode(nodes, {
      id: repoId,
      type: 'repo',
      title: repo,
      summary: 'Allowed public repository.',
      path: repo,
      url: `https://github.com/${repo}`,
      repo,
    });
    addEdge(edgeMap, edgeMap, repoId, projectId, 'belongs_to');
  }
  const primaryRepo = repos[0];

  const decisionsPath = join(root, 'DECISIONS.md');
  if (existsSync(decisionsPath)) {
    const updated = fileTime(root, 'DECISIONS.md');
    for (const d of parseDecisions(root, readFileSync(decisionsPath, 'utf8'), updated)) {
      addNode(nodes, d.node);
      textById.set(d.node.id, d.text);
      if (primaryRepo) addEdge(edgeMap, edgeMap, d.node.id, `repo:${primaryRepo}`, 'belongs_to');
    }
  }
  const goalsPath = join(root, 'GOAL.md');
  if (existsSync(goalsPath)) {
    const updated = fileTime(root, 'GOAL.md');
    for (const g of parseGoals(root, readFileSync(goalsPath, 'utf8'), updated)) {
      addNode(nodes, g.node);
      textById.set(g.node.id, g.text);
      if (primaryRepo) addEdge(edgeMap, edgeMap, g.node.id, `repo:${primaryRepo}`, 'belongs_to');
    }
  }
  const docFiles = walkMarkdown(join(root, 'docs'), root);
  for (const d of parseDocs(root, docFiles)) {
    addNode(nodes, d.node);
    textById.set(d.node.id, d.text);
    if (primaryRepo) addEdge(edgeMap, edgeMap, d.node.id, `repo:${primaryRepo}`, 'belongs_to');
  }

  if (includeGitHub) {
    for (const repo of repos) {
      const repoId = `repo:${repo}`;
      const client = makeClient(repo);
      const issues = typeof client?.listOpenIssues === 'function' ? await client.listOpenIssues() : [];
      const pulls = typeof client?.listOpenPulls === 'function' ? await client.listOpenPulls() : [];
      sources.add(`github:${repo}:issues`);
      sources.add(`github:${repo}:pulls`);
      for (const issue of issues) {
        const number = Number(issue?.number);
        if (!Number.isInteger(number) || number <= 0) continue;
        const id = `issue:${repo}#${number}`;
        const title = trimText(issue.title || `Issue ${number}`, 200);
        addNode(nodes, {
          id,
          type: 'issue',
          title,
          summary: trimText(issue.body || issue.title || '', 360),
          text: trimText(`${issue.title ?? ''}\n${issue.body ?? ''}`, 1500),
          url: `https://github.com/${repo}/issues/${number}`,
          repo,
          updated_at: isoOr(issue.updated_at, builtAt),
        });
        repoByNodeId.set(id, repo);
        textById.set(id, `${title}\n${issue.body ?? ''}`);
        addEdge(edgeMap, edgeMap, id, repoId, 'belongs_to');
      }
      for (const pr of pulls) {
        const number = Number(pr?.number);
        if (!Number.isInteger(number) || number <= 0) continue;
        const id = `pr:${repo}#${number}`;
        const title = trimText(pr.title || `PR ${number}`, 200);
        addNode(nodes, {
          id,
          type: 'pr',
          title,
          summary: trimText(pr.body || pr.title || '', 360),
          text: trimText(`${pr.title ?? ''}\n${pr.body ?? ''}`, 1500),
          url: `https://github.com/${repo}/pull/${number}`,
          repo,
          updated_at: isoOr(pr.updated_at, builtAt),
        });
        repoByNodeId.set(id, repo);
        textById.set(id, `${title}\n${pr.body ?? ''}`);
        addEdge(edgeMap, edgeMap, id, repoId, 'belongs_to');
      }
    }
  }

  detectReferences(textById, nodes, edgeMap, { repoByNodeId });

  // Goal -> decision links from Build log rows with a matching milestone.
  for (const [id, node] of nodes) {
    if (node.type !== 'decision' || !node.metric) continue;
    const goalId = `goal:${String(node.metric).toLowerCase()}`;
    if (nodes.has(goalId)) addEdge(edgeMap, edgeMap, goalId, id, 'decided_by');
  }

  // Supersedes links from DECISIONS.md text.
  for (const [id, text] of textById) {
    if (!nodes.get(id) || nodes.get(id).type !== 'decision') continue;
    for (const m of text.matchAll(/\bsupersedes\s+(D-\d+)\b/gi)) {
      const oldId = `decision:${m[1].toUpperCase()}`;
      if (nodes.has(oldId)) addEdge(edgeMap, edgeMap, id, oldId, 'supersedes');
    }
    for (const m of text.matchAll(/\bReplaced by\s+(D-\d+)\b/gi)) {
      const newId = `decision:${m[1].toUpperCase()}`;
      if (nodes.has(newId)) addEdge(edgeMap, edgeMap, newId, id, 'supersedes');
    }
  }

  const sortedNodes = [...nodes.values()].sort((a, b) => byString(a.id, b.id));
  const sortedEdges = [...edgeMap.values()].sort(
    (a, b) => byString(a.from, b.from) || byString(a.to, b.to) || byString(a.type, b.type),
  );
  const sortedSources = [...sources].sort(byString);
  const sha256 = createHash('sha256').update(sortedNodes.map((n) => n.id).join('\n')).digest('hex');
  const graph = {
    contract: GRAPH_CONTRACT,
    built_at: builtAt,
    nodes: sortedNodes,
    edges: sortedEdges,
    sources: sortedSources,
    sha256,
  };
  const privacy = scanLogText(JSON.stringify({ nodes: sortedNodes, edges: sortedEdges }));
  if (privacy.length > 0) {
    throw new Error(`graph contains private data (${privacy[0].rule})`);
  }
  return graph;
}

function newestInputMtime(root) {
  let newest = 0;
  for (const rel of localInputFiles(root)) {
    try {
      newest = Math.max(newest, statSync(join(root, rel)).mtimeMs);
    } catch {
      // a missing input is not data
    }
  }
  return newest;
}

/**
 * Check that the graph file is fresh and matches a local rebuild.
 * @param {{ root?: string, out?: string, allowPath?: string, now?: Function }} [opts]
 */
export async function checkContextGraph(opts = {}) {
  const root = resolve(opts.root ?? process.cwd());
  const out = resolve(opts.out ?? join(root, DEFAULT_OUT));
  if (!existsSync(out)) return { ok: false, reason: `graph file does not exist: ${relative(root, out) || out}` };
  let stored;
  try {
    stored = JSON.parse(readFileSync(out, 'utf8'));
  } catch {
    return { ok: false, reason: 'graph file is not valid JSON' };
  }
  if (typeof stored?.sha256 !== 'string' || !Array.isArray(stored?.nodes)) {
    return { ok: false, reason: 'graph file has no nodes or sha256' };
  }
  const outMtime = statSync(out).mtimeMs;
  const newest = newestInputMtime(root);
  if (newest > outMtime) {
    return { ok: false, reason: 'graph file is older than the newest input' };
  }
  const rebuilt = await buildContextGraph({ root, allowPath: opts.allowPath, now: opts.now, token: '', includeGitHub: false, log: { warn() {} } });
  if (rebuilt.sha256 !== stored.sha256) {
    return { ok: false, reason: 'sha256 does not match a local rebuild' };
  }
  if (rebuilt.nodes.length !== stored.nodes.length || rebuilt.edges.length !== stored.edges.length) {
    return { ok: false, reason: 'node or edge count does not match a local rebuild' };
  }
  return { ok: true, reason: 'fresh', sha256: stored.sha256, nodes: stored.nodes.length, edges: stored.edges.length, built_at: stored.built_at };
}

function parseArgs(argv) {
  const opts = { build: false, check: false, json: false, out: null, root: process.cwd(), allow: null, repos: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--build') opts.build = true;
    else if (arg === '--check') opts.check = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--root' && argv[i + 1]) opts.root = argv[++i];
    else if (arg === '--allow' && argv[i + 1]) opts.allow = argv[++i];
    else if (arg === '--repo' && argv[i + 1]) opts.repos.push(argv[++i]);
  }
  return opts;
}

function summary(graph) {
  return `context-graph: ${graph.nodes.length} nodes, ${graph.edges.length} edges, sha256 ${graph.sha256}, built ${graph.built_at}`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = resolve(opts.root);
  const out = opts.out ? resolve(opts.out) : join(root, DEFAULT_OUT);
  const allowPath = opts.allow ? resolve(opts.allow) : join(root, 'config', 'allow.json');
  try {
    if (opts.check) {
      const result = await checkContextGraph({ root, out, allowPath });
      if (opts.json) console.log(JSON.stringify(result));
      else console.log(`context-graph check: ${result.ok ? 'fresh' : 'stale'} (${result.reason}), sha256 ${result.sha256 ?? 'none'}`);
      process.exit(result.ok ? 0 : 1);
    }
    const allow = existsSync(allowPath) ? loadAllowList(allowPath) : loadAllowList(ALLOW_PATH);
    const graph = await buildContextGraph({
      root,
      allow,
      allowPath,
      repos: opts.repos,
      includeGitHub: Boolean(process.env.GITHUB_TOKEN),
    });
    if (opts.build || !opts.json) {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, `${JSON.stringify(graph, null, 2)}\n`);
    }
    if (opts.json) console.log(JSON.stringify(graph, null, 2));
    else console.log(summary(graph));
  } catch (err) {
    console.error(`context-graph: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

const invokedDirectly = process.argv[1] && /context-graph\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
