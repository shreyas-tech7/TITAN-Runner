import { contextStats, topConnected, type ContextGraph } from "@/lib/contextView";

/** Shows the build-time context graph. When the graph file is missing, the panel shows nothing. */
export default function ContextPanel({ graph }: { graph: ContextGraph | null | undefined }) {
  if (!graph) return null;
  const stats = contextStats(graph);
  const top = topConnected(graph, 10);
  return (
    <section className="section" aria-label="Context graph">
      <div className="section-head">
        <span className="label">Context</span>
      </div>
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Context graph</span>
          <span className="row-quiet mono" title={stats.sha256}>{stats.sha256.slice(0, 12)}</span>
        </div>
        <div className="row-quiet" style={{ marginBottom: 8 }}>
          {stats.nodes} nodes · {stats.edges} edges · built {stats.built_at}
        </div>
        <div className="label" style={{ marginBottom: 4 }}>Most connected nodes</div>
        <ol className="mono" style={{ margin: 0, paddingLeft: 20, fontSize: 12 }}>
          {top.map((row) => (
            <li key={row.id}>
              {row.title} <span className="row-quiet">({row.type}, {row.degree})</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
