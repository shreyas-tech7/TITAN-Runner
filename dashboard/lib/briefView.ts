/** View model for the committed morning brief. A missing or broken file gives null. */
export type BriefEvidence = Record<string, unknown> | string;

export type BriefItem = {
  id: string;
  kind: string;
  repo: string;
  subject: string;
  severity: number;
  why: string;
  next: string;
  evidence: BriefEvidence;
  deadline_days: number | null;
};

export type MorningBrief = {
  contract: string;
  built_at: string;
  date: string;
  scan_seconds: number;
  top: BriefItem[];
  wait: BriefItem[];
};

function parseItem(value: unknown): BriefItem | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.subject !== "string") return null;
  if (typeof item.repo !== "string" || typeof item.why !== "string") return null;
  if (typeof item.next !== "string" || typeof item.severity !== "number") return null;
  if (!item.evidence || (typeof item.evidence !== "object" && typeof item.evidence !== "string")) return null;
  return {
    id: item.id,
    kind: typeof item.kind === "string" ? item.kind : "signal",
    repo: item.repo,
    subject: item.subject,
    severity: item.severity,
    why: item.why,
    next: item.next,
    evidence: item.evidence as BriefEvidence,
    deadline_days: typeof item.deadline_days === "number" ? item.deadline_days : null,
  };
}

export function parseBrief(value: unknown): MorningBrief | null {
  if (!value || typeof value !== "object") return null;
  const b = value as Record<string, unknown>;
  if (typeof b.built_at !== "string" || typeof b.date !== "string") return null;
  if (!Array.isArray(b.top) || !Array.isArray(b.wait)) return null;
  const top = b.top.map(parseItem);
  const wait = b.wait.map(parseItem);
  if (top.some((item) => item === null) || wait.some((item) => item === null)) return null;
  return {
    contract: typeof b.contract === "string" ? b.contract : "1",
    built_at: b.built_at,
    date: b.date,
    scan_seconds: typeof b.scan_seconds === "number" ? b.scan_seconds : 0,
    top: top as BriefItem[],
    wait: wait as BriefItem[],
  };
}
