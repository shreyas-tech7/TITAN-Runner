/** Server-side reader for the committed morning brief. A missing or broken file gives null. */
import { existsSync, readFileSync } from "node:fs";
import { parseBrief, type MorningBrief } from "./briefView";

export function readBriefFile(path: string): MorningBrief | null {
  if (!existsSync(path)) return null;
  try {
    return parseBrief(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return null;
  }
}
