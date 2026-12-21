/** Server-side reader for the context graph file. A missing or broken file gives null. */
import { existsSync, readFileSync } from "node:fs";
import { parseContextGraph, type ContextGraph } from "./contextView";

export function readContextGraphFile(path: string): ContextGraph | null {
  if (!existsSync(path)) return null;
  try {
    return parseContextGraph(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return null;
  }
}
