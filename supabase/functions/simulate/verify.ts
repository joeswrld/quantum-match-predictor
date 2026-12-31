// Independent analytical baseline. Deliberately shares no counting or sampling code with core.ts:
// results come from Poisson series over the goal margin and total, not from a score grid.
import type { Markets, SimConfig, SimInput } from "./core.ts";

const K = 90; // series length; the omitted tail is below 1e-12 for means up to 26
const logFactorial = [0];
for (let i = 1; i <= 2 * K; i++) logFactorial[i] = logFactorial[i - 1]! + Math.log(i);
export const pmf = (l: number, k: number) =>
  k < 0 ? 0 : l === 0 ? (k === 0 ? 1 : 0) : Math.exp(k * Math.log(l) - l - logFactorial[k]!);
const above = (l: number, k: number) => {
  let under = 0;
  for (let i = 0; i <= k; i++) under += pmf(l, i);
  return Math.max(0, 1 - under);
};

function rhoFor(lh: number, la: number, c: SimConfig) {
  if (c.model !== "dixon-coles") return 0;
  let r = c.rho;
  if (lh > 0) r = Math.max(r, -1 / lh);
  if (la > 0) r = Math.max(r, -1 / la);
  return Math.min(r, 1, lh * la > 0 ? 1 / (lh * la) : 1);
}

export function analytic(i: SimInput, c: SimConfig) {
  const lh = i.lambdaHome,
    la = i.lambdaAway;
  const l3 = c.model === "bivariate" ? Math.min(c.covariance, lh, la) : 0;
  const x = lh - l3,
    y = la - l3;
  // margin = home - away: the shared goals cancel (Skellam distribution)
  const margin = new Map<number, number>();
  for (let d = -K; d <= K; d++) {
    let p = 0;
    for (let a = Math.max(0, -d); a <= K; a++) p += pmf(x, a + d) * pmf(y, a);
    margin.set(d, p);
  }
  // total goals = Poisson(x + y) + 2 * Poisson(l3)
  const total = Array.from({ length: 12 }, (_, t) => {
    let p = 0;
    for (let s = 0; 2 * s <= t; s++) p += pmf(l3, s) * pmf(x + y, t - 2 * s);
    return p;
  });
  let btts = 1 - Math.exp(-lh) - Math.exp(-la) + Math.exp(-(lh + la - l3));

  // Dixon-Coles moves mass between four cells; marginals are unchanged
  const rho = rhoFor(lh, la, c);
  const base = Math.exp(-(lh + la));
  const d00 = -lh * la * rho * base,
    d01 = lh * rho * base * la,
    d10 = la * rho * base * lh,
    d11 = -rho * base * lh * la;
  margin.set(0, margin.get(0)! + d00 + d11);
  margin.set(1, margin.get(1)! + d10);
  margin.set(-1, margin.get(-1)! + d01);
  total[0]! += d00;
  total[1]! += d01 + d10;
  total[2]! += d11;
  btts += d11;

  const where = (f: (d: number) => boolean) =>
    [...margin].reduce((s, [d, p]) => s + (f(d) ? p : 0), 0);
  const home = where((d) => d > 0),
    draw = margin.get(0)!,
    away = where((d) => d < 0);
  const m: Markets = {
    home,
    draw,
    away,
    dc_1x: home + draw,
    dc_x2: draw + away,
    dc_12: home + away,
    btts_yes: btts,
    btts_no: 1 - btts,
    expected_home: lh,
    expected_away: la,
    expected_total: lh + la,
  };
  let under = 0;
  for (let g = 0; g <= 5; g++) {
    under += total[g]!;
    m[`under_${g}_5`] = under;
    m[`over_${g}_5`] = 1 - under;
  }
  for (let g = 0; g <= 3; g++) {
    m[`home_over_${g}_5`] = above(lh, g);
    m[`away_over_${g}_5`] = above(la, g);
  }
  const score = (h: number, a: number) => {
    if (c.model === "bivariate") {
      let p = 0;
      for (let s = 0; s <= Math.min(h, a); s++) p += pmf(x, h - s) * pmf(y, a - s) * pmf(l3, s);
      return p;
    }
    const delta = h < 2 && a < 2 ? [d00, d01, d10, d11][h * 2 + a]! : 0;
    return pmf(lh, h) * pmf(la, a) + delta;
  };
  const handicapWin = (line: number) => {
    const parts = Math.abs(line % 0.5) === 0.25 ? [line - 0.25, line + 0.25] : [line];
    return parts.reduce((s, p) => s + where((d) => d + p > 0), 0) / parts.length;
  };
  return { markets: m, score, handicapWin };
}
