import type { MorningBrief } from "@/lib/briefView";

/** Shows the top items of data/brief.json. It hides itself when the brief file is missing. */
export default function TodayPanel({ brief }: { brief: MorningBrief | null | undefined }) {
  if (!brief || brief.top.length === 0) return null;
  return (
    <section className="section" aria-label="Today brief">
      <div className="section-head">
        <span className="label">Today</span>
      </div>
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Today brief</span>
          <span className="row-quiet mono">{brief.date}</span>
        </div>
        <div className="row-quiet" style={{ marginBottom: 8 }}>
          {brief.top.length} top items · wait list {brief.wait.length} · scan {brief.scan_seconds}s
        </div>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          {brief.top.map((item) => (
            <li key={item.id} style={{ marginBottom: 6 }}>
              <span className="mono">[S{item.severity}]</span> {item.subject}{" "}
              <span className="row-quiet">({item.repo})</span>
              <div className="row-quiet">{item.why}</div>
              <div className="mono" style={{ fontSize: 12 }}>Next: {item.next}</div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
