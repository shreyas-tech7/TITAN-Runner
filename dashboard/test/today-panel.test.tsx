import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import TodayPanel from "../components/TodayPanel";
import { readBriefFile } from "../lib/briefFile";
import { parseBrief } from "../lib/briefView";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("Today panel reads data/brief.json and shows the top items with repo and next step", () => {
  const raw = JSON.parse(readFileSync(join(ROOT, "data", "brief.json"), "utf8"));
  const fileBrief = readBriefFile(join(ROOT, "data", "brief.json"));
  assert.ok(fileBrief, "the brief file parses");
  assert.deepEqual(fileBrief, parseBrief(raw), "the render path uses the committed brief file");
  const html = renderToStaticMarkup(<TodayPanel brief={fileBrief} />);
  assert.match(html, /Today brief/);
  assert.ok(html.includes(fileBrief!.date));
  assert.equal(fileBrief!.top.length, 5);
  for (const item of fileBrief!.top) {
    assert.ok(html.includes(item.subject), item.subject);
    assert.ok(html.includes(item.repo), item.repo);
    assert.ok(html.includes(item.next), item.next);
  }
  const page = readFileSync(join(ROOT, "dashboard", "app", "page.tsx"), "utf8");
  assert.match(page, /readBriefFile/);
  assert.match(page, /DashboardPageClient contextGraph=\{contextGraph\} brief=\{brief\}/);
});

test("Today panel hides itself when the brief file is missing or broken", () => {
  const dir = mkdtempSync(join(tmpdir(), "titan-brief-missing-"));
  try {
    const missing = readBriefFile(join(dir, "brief.json"));
    assert.equal(missing, null);
    assert.equal(renderToStaticMarkup(<TodayPanel brief={missing} />), "");
    assert.equal(parseBrief({ built_at: "x", date: "2026-12-21", top: [{ id: 1 }], wait: [] }), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
