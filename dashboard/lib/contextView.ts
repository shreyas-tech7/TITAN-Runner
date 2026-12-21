/** Read-only view helpers for the context graph file (`data/context-graph.json`). */

export interface ContextNode {
  id: string;
  type: string;
  title: string;
  summary?: string;
  path?: string;
  url?: string;
  repo?: string;
  metric?: string;
  updated_at?: string;
}

export interface ContextEdge {
  from: string;
  to: string;
  type: string;
}

export interface ContextGraph {
  contract: string;
  built_at: string;
  nodes: ContextNode[];
  edges: ContextEdge[];
  sources: string[];
  sha256: string;
}

export interface ContextStats {
  nodes: number;
  edges: number;
  built_at: string;
  sha256: string;
}

export interface ConnectedRow {
  id: string;
  type: string;
  title: string;
  degree: number;
}

/** Accept only a complete graph object. A missing or broken file gives null. */
export function parseContextGraph(value: unknown): ContextGraph | null {
  if (!value || typeof value !== "object") return null;
  const g = value as Partial<ContextGraph>;
  if (typeof g.built_at !== "string" || typeof g.sha256 !== "string") return null;
  if (!Array.isArray(g.nodes) || !Array.isArray(g.edges) || !Array.isArray(g.sources)) return null;
  if (!g.nodes.every((n) => n && typeof n.id === "string" && typeof n.title === "string" && typeof n.type === "string")) return null;
  if (!g.edges.every((e) => e && typeof e.from === "string" && typeof e.to === "string" && typeof e.type === "string")) return null;
  return {
    contract: typeof g.contract === "string" ? g.contract : "1",
    built_at: g.built_at,
    nodes: g.nodes,
    edges: g.edges,
    sources: g.sources.filter((s): s is string => typeof s === "string"),
    sha256: g.sha256,
  };
}

export function contextStats(graph: ContextGraph): ContextStats {
  return { nodes: graph.nodes.length, edges: graph.edges.length, built_at: graph.built_at, sha256: graph.sha256 };
}

/** The most connected nodes, sorted by degree and then id. */
export function topConnected(graph: ContextGraph, limit = 10): ConnectedRow[] {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const degrees = new Map<string, number>();
  for (const node of graph.nodes) degrees.set(node.id, 0);
  for (const edge of graph.edges) {
    if (byId.has(edge.from)) degrees.set(edge.from, (degrees.get(edge.from) ?? 0) + 1);
    if (byId.has(edge.to)) degrees.set(edge.to, (degrees.get(edge.to) ?? 0) + 1);
  }
  return [...byId.values()]
    .map((node) => ({ id: node.id, type: node.type, title: node.title, degree: degrees.get(node.id) ?? 0 }))
    .sort((a, b) => b.degree - a.degree || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, Math.max(0, limit));
}
