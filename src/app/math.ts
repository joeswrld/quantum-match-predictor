import type { Match } from "./data";

const pois = (l: number, k: number) => {
  let p = Math.exp(-l);
  for (let i = 1; i <= k; i++) p *= l / i;
  return p;
};

/** Independent Poisson goals model. */
export function poisson(home: number, away: number) {
  const grid: { score: string; p: number }[] = [];
  for (let h = 0; h <= 10; h++)
    for (let a = 0; a <= 10; a++)
      grid.push({ score: `${h}-${a}`, p: pois(home, h) * pois(away, a) });
  const t = home + away;
  const under = Math.exp(-t) * (1 + t);
  return { under, over: 1 - under, top: grid.sort((a, b) => b.p - a.p).slice(0, 5) };
}

export { wilson } from "../../supabase/functions/simulate/core";

/** Scores finished matches that have a full 1X2 prediction. Brier is the three-outcome sum (0 to 2). */
export function score(matches: Match[]) {
  const rows = matches.flatMap((m) => {
    const p = m.prediction,
      r = m.result;
    if (
      !r ||
      p?.probability_home == null ||
      p.probability_draw == null ||
      p.probability_away == null
    )
      return [];
    const probs = [p.probability_home, p.probability_draw, p.probability_away].map(Number);
    const actual = r.home_score > r.away_score ? 0 : r.home_score === r.away_score ? 1 : 2;
    const conf = Math.max(...probs);
    return [
      {
        m,
        conf,
        hit: probs.indexOf(conf) === actual,
        brier: probs.reduce((s, x, i) => s + (x - (i === actual ? 1 : 0)) ** 2, 0),
      },
    ];
  });
  const n = rows.length;
  return {
    rows,
    n,
    accuracy: n ? rows.filter((r) => r.hit).length / n : null,
    brier: n ? rows.reduce((s, r) => s + r.brier, 0) / n : null,
  };
}
export const pct = (x: number | null | undefined) =>
  x == null ? "–" : `${(Number(x) * 100).toFixed(1)}%`;
