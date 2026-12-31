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
/** A score is stored only for a finished match with both numbers present. */
export const resultOf = (m: any) =>
  m.status === "finished" && num(m.score?.home) !== null && num(m.score?.away) !== null
    ? { home_score: num(m.score.home)!, away_score: num(m.score.away)! }
    : null;

/** Numeric statistics only: missing values and flags are left out. */
export const statEntries = (stats: Record<string, unknown> | null | undefined) =>
  Object.entries(stats ?? {}).flatMap(([k, v]) => {
    const value = typeof v === "boolean" ? null : num(v);
    if (value === null || ["team_id", "team_name"].includes(k) || k.endsWith("_as_of")) return [];
    const names: Record<string, string> = {
      ball_possession: "possession",
      shots_on: "shots_on_target",
      shots_total: "shots",
      tackles_total: "tackles",
    };
    return [{ statistic_key: names[k] ?? k, value }];
  });
/** The running score, kept apart from final results so history is never polluted. */
export const liveScoreOf = (m: any) => {
  const live = status(m.status) === "live";
  return {
    live_home_score: live ? num(m.score?.home) : null,
    live_away_score: live ? num(m.score?.away) : null,
  };
};

/** One row per conflict key (the last wins): Postgres rejects an upsert that hits a row twice. */
export const byConflict = <T extends Record<string, unknown>>(rows: T[], onConflict: string) =>
  uniq(rows, (r) =>
    onConflict
      .split(",")
      .map((column) => r[column])
      .join("|"),
  );
