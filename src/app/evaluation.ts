export type EvalRow = {
  model_version: string;
  is_backtest: boolean;
  kickoff_at: string;
  p: number;
  p_base: number;
  y: number;
};

/** poisson-v2 was fitted on matches before this date, so only later ones are unseen. */
const FITTED_BEFORE = Date.parse("2026-10-01T00:00:00Z");

export function brierByPeriod(rows: EvalRow[]) {
  const groups = new Map<string, EvalRow[]>();
  for (const r of rows) {
    const key = [
      r.model_version,
      r.is_backtest ? "Backtest" : "Live",
      Date.parse(r.kickoff_at) < FITTED_BEFORE ? "Before October 2026" : "October 2026 onwards",
    ].join("|");
    const group = groups.get(key);
    if (group) group.push(r);
    else groups.set(key, [r]);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => {
      const [model = "", type = "", period = ""] = key.split("|");
      const mean = (f: (r: EvalRow) => number) => list.reduce((t, r) => t + f(r), 0) / list.length;
      return {
        model,
        type,
        period,
        n: list.length,
        brier: mean((r) => (r.p - r.y) ** 2),
        base: mean((r) => (r.p_base - r.y) ** 2),
      };
    });
}
