export const status = (s: string) =>
  ["FT", "AET", "PEN"].includes(s)
    ? "finished"
    : ["NS", "TBD"].includes(s)
      ? "scheduled"
      : s === "PST"
        ? "postponed"
        : ["CANC", "ABD", "AWD", "WO"].includes(s)
          ? "cancelled"
          : "live";

/** Missing or non-numeric values return null and are never stored as zero. */
export const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace("%", ""));
  return Number.isFinite(n) ? n : null;
};

export const valid = (f: any) =>
  !!(
    f?.fixture?.id &&
    f.teams?.home?.id &&
    f.teams?.away?.id &&
    f.teams.home.id !== f.teams.away.id
  ) && !Number.isNaN(Date.parse(f.fixture.date));

export const uniq = <T>(rows: T[], key: (r: T) => string) => [
  ...new Map(rows.map((r) => [key(r), r])).values(),
];
