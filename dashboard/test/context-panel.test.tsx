import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import ContextPanel from "../components/ContextPanel";
import { contextGraph } from "../lib/contextGraph";
import { contextStats, parseContextGraph, topConnected } from "../lib/contextView";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("context panel uses data/context-graph.json and shows counts, stamp, hash and top nodes", () => {
  const raw = JSON.parse(readFileSync(join(ROOT, "data", "context-graph.json"), "utf8"));
  const fileGraph = parseContextGraph(raw);
  assert.ok(fileGraph, "the graph file parses");
  assert.deepEqual(contextGraph, fileGraph, "the render path uses the committed graph file");
  const stats = contextStats(fileGraph!);
  const html = renderToStaticMarkup(<ContextPanel graph={fileGraph} />);
  assert.match(html, new RegExp(`${stats.nodes} nodes`));
  assert.match(html, new RegExp(`${stats.edges} edges`));
  assert.ok(html.includes(stats.built_at));
  assert.ok(html.includes(stats.sha256.slice(0, 12)));
  const top = topConnected(fileGraph!, 10);
  assert.equal(top.length, Math.min(10, fileGraph!.nodes.length));
  for (const row of top) assert.ok(html.includes(row.title), row.title);
  const page = readFileSync(join(ROOT, "dashboard", "app", "page.tsx"), "utf8");
  assert.match(page, /contextGraph/);
  assert.match(page, /ContextPanel graph=\{contextGraph\}/);
});

test("context panel shows nothing when the graph file is missing", () => {
  assert.equal(parseContextGraph(undefined), null);
  assert.equal(parseContextGraph(null), null);
  assert.equal(renderToStaticMarkup(<ContextPanel graph={null} />), "");
});
