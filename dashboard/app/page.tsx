import { join } from "node:path";
import DashboardPageClient from "@/components/DashboardPageClient";
import { readContextGraphFile } from "@/lib/contextFile";

/** The page reads the committed graph at build time. A missing file gives a null panel. */
export default function Page() {
  const contextGraph = readContextGraphFile(join(process.cwd(), "..", "data", "context-graph.json"));
  return <DashboardPageClient contextGraph={contextGraph} />;
}
