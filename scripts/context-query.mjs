#!/usr/bin/env node
/**
 * @file T2 context graph queries. Read only. Each query prints plain text or JSON.
 *
 *   node scripts/context-query.mjs --about <text> [--json] [--file <path>]
 *   node scripts/context-query.mjs --neighbors <node-id> [--json] [--file <path>]
 *   node scripts/context-query.mjs --stale [--json] [--file <path>]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DEFAULT_GRAPH = join('data', 'context-graph.json');

function byString(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortById(a, b) {
  return byString(a.id, b.id);
}

/** Nodes whose title, summary, path or id mentions the text. */
export function queryAbout(graph, text) {
  const needle = String(text ?? '').trim().toLowerCase();
  if (!needle) return [];
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  return nodes
    .filter((node) => [node.title, node.summary, node.text, node.path, node.id].some((v) => String(v ?? '').toLowerCase().includes(needle)))
    .sort(sortById);
}

/** Direct edges of one node, in both directions. */
export function queryNeighbors(graph, nodeId) {
  const nodes = new Map((graph?.nodes ?? []).map((node) => [node.id, node]));
  if (!nodes.has(nodeId)) return null;
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const rows = [];
  for (const edge of edges) {
    if (edge.from !== nodeId && edge.to !== nodeId) continue;
    const neighborId = edge.from === nodeId ? edge.to : edge.from;
    const neighbor = nodes.get(neighborId);
    rows.push({
      edge_type: edge.type,
      direction: edge.from === nodeId ? 'out' : 'in',
      neighbor: neighborId,
      type: neighbor?.type ?? 'unknown',
      title: neighbor?.title ?? neighborId,
    });
  }
  return rows.sort(
    (a, b) =>
      byString(a.neighbor, b.neighbor) ||
      byString(a.edge_type, b.edge_type) ||
      byString(a.direction, b.direction),
  );
}

/** Docs and decisions older than the newest changed node. */
export function queryStale(graph) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  let newest = 0;
  for (const node of nodes) {
    if (node.type === 'project' || node.type === 'repo') continue;
    const t = Date.parse(node.updated_at ?? '');
    if (Number.isFinite(t) && t > newest) newest = t;
  }
  if (newest === 0) return [];
  return nodes
    .filter((node) => (node.type === 'doc' || node.type === 'decision') && Number.isFinite(Date.parse(node.updated_at ?? '')))
    .filter((node) => Date.parse(node.updated_at) < newest)
    .sort(sortById);
}

function parseArgs(argv) {
  const opts = { about: null, neighbors: null, stale: false, json: false, file: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--about' && argv[i + 1] !== undefined) opts.about = argv[++i];
    else if (arg === '--neighbors' && argv[i + 1] !== undefined) opts.neighbors = argv[++i];
    else if (arg === '--stale') opts.stale = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--file' && argv[i + 1]) opts.file = argv[++i];
  }
  return opts;
}

function printRow(row) {
  if (row.edge_type) {
    console.log(`${row.direction}\t${row.edge_type}\t${row.neighbor}\t${row.type}\t${row.title}`);
  } else if (row.updated_at) {
    console.log(`${row.id}\t${row.type}\t${row.updated_at}\t${row.title}`);
  } else {
    console.log(`${row.id}\t${row.type}\t${row.title}`);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const mode = opts.about !== null ? 'about' : opts.neighbors !== null ? 'neighbors' : opts.stale ? 'stale' : null;
  if (!mode) {
    console.error('context-query: give one of --about <text>, --neighbors <node-id>, --stale.');
    process.exit(2);
  }
  const file = opts.file ? resolve(opts.file) : resolve(DEFAULT_GRAPH);
  if (!existsSync(file)) {
    console.error(`context-query: graph file does not exist: ${file}`);
    process.exit(1);
  }
  let graph;
  try {
    graph = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    console.error(`context-query: graph file is not valid JSON: ${file}`);
    process.exit(1);
  }
  let results;
  let input = null;
  if (mode === 'about') {
    input = opts.about;
    results = queryAbout(graph, opts.about);
  } else if (mode === 'neighbors') {
    input = opts.neighbors;
    results = queryNeighbors(graph, opts.neighbors);
    if (results === null) {
      console.error(`context-query: node not found: ${opts.neighbors}`);
      process.exit(1);
    }
  } else {
    results = queryStale(graph);
  }
  if (opts.json) {
    console.log(JSON.stringify({ query: mode, input, results }));
    return;
  }
  if (results.length === 0) {
    console.log('no results');
    return;
  }
  for (const row of results) printRow(row);
}

const invokedDirectly = process.argv[1] && /context-query\.mjs$/.test(process.argv[1]);
if (invokedDirectly) main();
