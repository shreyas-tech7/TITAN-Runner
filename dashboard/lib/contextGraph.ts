/** The context graph is bundled at build time from the repo file. The dashboard makes no fetch for it. */
import raw from "../../data/context-graph.json";
import { parseContextGraph } from "./contextView";

export const contextGraph = parseContextGraph(raw);
