export const status = (s: string) => (s === "in_progress" ? "live" : s);

/** Missing or non-numeric values return null and are never stored as zero. */
export const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace("%", ""));
  return Number.isFinite(n) ? n : null;
};

export const valid = (m: any) =>
  !!(m?.id && m.home?.id && m.away?.id && m.home.id !== m.away.id) &&
  !Number.isNaN(Date.parse(m.kickoff_utc));

export const uniq = <T>(rows: T[], key: (r: T) => string) => [
  ...new Map(rows.map((r) => [key(r), r])).values(),
];