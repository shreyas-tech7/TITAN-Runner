import { join } from "node:path";
import DashboardPageClient from "@/components/DashboardPageClient";
import { readContextGraphFile } from "@/lib/contextFile";
import { readBriefFile } from "@/lib/briefFile";

/** The page reads the committed graph and brief at build time. A missing file gives a null panel. */
export default function Page() {
  const contextGraph = readContextGraphFile(join(process.cwd(), "..", "data", "context-graph.json"));
  const brief = readBriefFile(join(process.cwd(), "..", "data", "brief.json"));
  return <DashboardPageClient contextGraph={contextGraph} brief={brief} />;
}
