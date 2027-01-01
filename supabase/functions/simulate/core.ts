// Monte Carlo core. No dependencies, so the edge function, browser and tests share it.
// Method notes: docs/simulation-engine.md
export const ENGINE_VERSION = "mc-1.0.0";
export const SIZE = 64; // goals 0..63 per side; larger values are counted in the last bin
export const MAX_LAMBDA = 20;

export type ModelKind = "independent" | "bivariate" | "dixon-coles";
export type SimInput = { lambdaHome: number; lambdaAway: number };
export type SimConfig = {
  seed: string;
  model: ModelKind;
  rho: number; // Dixon-Coles low-score parameter
  covariance: number; // shared Poisson rate of the bivariate model
  batchSize: number;
  minRuns: number;
  maxRuns: number;
  tolerance: number; // target 95% half-width on the headline markets
  parallel: number; // batches per wave; never changes the result
  knockout: boolean; // extra time and penalties, only for knockout ties
  firstHalfShare: number | null; // share of goals before half time, from stored events
};
export const DEFAULTS: SimConfig = {
  seed: "qm-1",
  model: "dixon-coles",
  rho: -0.08,
  covariance: 0.1,
  batchSize: 2000,
  minRuns: 10000,
  maxRuns: 100000,
  tolerance: 0.005,
  parallel: 1,
  knockout: false,
  firstHalfShare: null,
};

export function invalid(i: SimInput, c: SimConfig): string | null {
  for (const l of [i.lambdaHome, i.lambdaAway])
    if (!Number.isFinite(l) || l < 0 || l > MAX_LAMBDA)
      return `Expected goals must be 0 to ${MAX_LAMBDA}`;
  if (!Number.isInteger(c.batchSize) || c.batchSize < 1)
    return "Batch size must be a positive integer";
  if (!(c.minRuns >= 1 && c.maxRuns >= c.minRuns && c.maxRuns <= 2_000_000))
    return "Simulation budget must satisfy 1 <= min <= max <= 2,000,000";
  if (!(c.tolerance > 0)) return "Tolerance must be positive";
  if (!(c.covariance >= 0) || !Number.isFinite(c.rho)) return "Invalid correlation parameter";
  return null;
}

/** FNV-1a, used for seeds and checksums. */
export function hash(s: string, h = 2166136261) {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** sfc32 generator seeded from a string. */
export function rng(seed: string) {
  let a = hash(seed, 0x9e3779b9),
    b = hash(seed, 0x243f6a88),
    c = hash(seed, 0xb7e15162),
    d = hash(seed);
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 15; i++) next();
  return next;
}
export type Rng = ReturnType<typeof rng>;

/** Knuth's product method; exact for the validated range of means. */
export function poissonSample(l: number, r: Rng) {
  if (l <= 0) return 0;
  const limit = Math.exp(-l);
  let k = 0,
    p = r();
  while (p > limit) {
    k++;
    p *= r();
  }
  return k;
}

/** Keeps every Dixon-Coles factor non-negative. */
export const boundedRho = (lh: number, la: number, rho: number) =>
  Math.min(
    Math.max(rho, lh > 0 ? -1 / lh : -1, la > 0 ? -1 / la : -1),
    lh * la > 0 ? Math.min(1, 1 / (lh * la)) : 1,
  );

/** One full-time score. Dixon-Coles is drawn by rejection from independent Poisson goals. */
export function sampler(i: SimInput, c: SimConfig): (r: Rng) => [number, number] {
  const { lambdaHome: lh, lambdaAway: la } = i;
  if (c.model === "bivariate") {
    const l3 = Math.min(c.covariance, lh, la);
    return (r) => {
      const s = poissonSample(l3, r);
      return [poissonSample(lh - l3, r) + s, poissonSample(la - l3, r) + s];
    };
  }
  if (c.model === "independent") return (r) => [poissonSample(lh, r), poissonSample(la, r)];
  const rho = boundedRho(lh, la, c.rho);
  const tau = [1 - lh * la * rho, 1 + lh * rho, 1 + la * rho, 1 - rho];
  const top = Math.max(1, ...tau);
  return (r) => {
    for (;;) {
      const h = poissonSample(lh, r),
        a = poissonSample(la, r);
      const t = h < 2 && a < 2 ? tau[h * 2 + a]! : 1;
      if (r() * top < t) return [h, a];
    }
  };
}

export type Batch = {
  index: number;
  iterations: number;
  grid: Uint32Array;
  firstHalf: Uint32Array | null;
  advanceHome: number | null;
};

/** Extra time (a third of 90 minutes) then a shootout with equal 75% conversion (assumption). */
function homeAdvances(i: SimInput, r: Rng) {
  const h = poissonSample(i.lambdaHome / 3, r),
    a = poissonSample(i.lambdaAway / 3, r);
  if (h !== a) return h > a;
  let x = 0,
    y = 0;
  for (let k = 0; k < 5; k++) {
    if (r() < 0.75) x++;
    if (r() < 0.75) y++;
  }
  while (x === y) {
    if (r() < 0.75) x++;
    if (r() < 0.75) y++;
  }
  return x > y;
}

const cell = (h: number, a: number) => Math.min(h, SIZE - 1) * SIZE + Math.min(a, SIZE - 1);

/** Each batch has its own random streams, so batches can run anywhere in any order. */
export function runBatch(i: SimInput, c: SimConfig, index: number): Batch {
  const n = Math.min(c.batchSize, c.maxRuns - index * c.batchSize);
  const draw = sampler(i, c);
  const main = rng(`${c.seed}|${index}`);
  const side = rng(`${c.seed}|side|${index}`);
  const grid = new Uint32Array(SIZE * SIZE);
  const firstHalf = c.firstHalfShare == null ? null : new Uint32Array(SIZE * SIZE);
  let advance = 0;
  for (let k = 0; k < n; k++) {
    const [h, a] = draw(main);
    grid[cell(h, a)]!++;
    if (firstHalf) {
      let x = 0,
        y = 0;
      for (let g = 0; g < h; g++) if (side() < c.firstHalfShare!) x++;
      for (let g = 0; g < a; g++) if (side() < c.firstHalfShare!) y++;
      firstHalf[cell(x, y)]!++;
    }
    if (c.knockout && (h > a || (h === a && homeAdvances(i, side)))) advance++;
  }
  return { index, iterations: n, grid, firstHalf, advanceHome: c.knockout ? advance : null };
}

export function forEachCell(grid: ArrayLike<number>, f: (h: number, a: number, v: number) => void) {
  for (let k = 0; k < grid.length; k++) if (grid[k]) f(Math.floor(k / SIZE), k % SIZE, grid[k]!);
}

export type Markets = Record<string, number>;
export const GOAL_LINES = [0, 1, 2, 3, 4, 5];

/** Every probability market, counted from the simulated score grid. */
export function markets(grid: ArrayLike<number>, n: number): Markets {
  const m: Markets = {};
  const add = (key: string, on: boolean, v: number) => (m[key] = (m[key] ?? 0) + (on ? v : 0));
  let eh = 0,
    ea = 0;
  forEachCell(grid, (h, a, v) => {
    eh += h * v;
    ea += a * v;
    add("home", h > a, v);
    add("draw", h === a, v);
    add("away", h < a, v);
    add("dc_1x", h >= a, v);
    add("dc_x2", h <= a, v);
    add("dc_12", h !== a, v);
    add("total_odd", (h + a) % 2 === 1, v);
    add("total_even", (h + a) % 2 === 0, v);
    add("btts_yes", h > 0 && a > 0, v);
    add("btts_no", h === 0 || a === 0, v);
    for (const g of GOAL_LINES) {
      add(`over_${g}_5`, h + a > g, v);
      add(`under_${g}_5`, h + a <= g, v);
    }
    for (const g of [0, 1, 2, 3]) {
      add(`home_over_${g}_5`, h > g, v);
      add(`away_over_${g}_5`, a > g, v);
    }
  });
  for (const k in m) m[k]! /= n;
  return { ...m, expected_home: eh / n, expected_away: ea / n, expected_total: (eh + ea) / n };
}

export type Handicap = { line: number; win: number; push: number; loss: number };
export const HANDICAP_LINES = [-2, -1.5, -1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1, 1.5, 2];
/** Home-side Asian handicap as stake shares; a quarter line is split over its two neighbours. */
export function handicaps(grid: ArrayLike<number>, n: number): Handicap[] {
  return HANDICAP_LINES.map((line) => {
    const parts = Math.abs(line % 0.5) === 0.25 ? [line - 0.25, line + 0.25] : [line];
    const out = { line, win: 0, push: 0, loss: 0 };
    forEachCell(grid, (h, a, v) => {
      for (const p of parts) {
        const d = h - a + p;
        out[d > 0 ? "win" : d < 0 ? "loss" : "push"] += v / n / parts.length;
      }
    });
    return out;
  });
}

/** 95% Wilson score interval. */
export function wilson(p: number, n: number): [number, number] {
  const z = 1.96,
    d = 1 + (z * z) / n,
    c = p + (z * z) / (2 * n),
    m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}
export const standardError = (p: number, n: number) => Math.sqrt(Math.max(0, p * (1 - p)) / n);

export const HEADLINE = ["home", "draw", "away", "over_1_5", "over_2_5", "btts_yes"];
export type Point = { n: number; halfWidth: number; drift: number } & Markets;
export type Checkpoint = { batches: Batch[] };
export type SimResult = {
  runs: number;
  grid: Uint32Array;
  firstHalf: Uint32Array | null;
  advanceHome: number | null;
  batches: Batch[];
  history: Point[];
  converged: boolean;
  stopReason: "converged" | "budget" | "cancelled";
};
export type Options = {
  signal?: AbortSignal;
  resume?: Checkpoint; // batches of an earlier cancelled run with the same input and config
  onProgress?: (p: Point, batches: number) => void;
  execute?: (indices: number[]) => Promise<Batch[]>; // e.g. a pool of workers
};

/** Adds batches until the interval is narrow and the estimates have stopped moving. */
export async function runSimulation(
  i: SimInput,
  c: SimConfig,
  o: Options = {},
): Promise<SimResult> {
  const problem = invalid(i, c);
  if (problem) throw new Error(problem);
  const grid = new Uint32Array(SIZE * SIZE);
  const firstHalf = c.firstHalfShare == null ? null : new Uint32Array(SIZE * SIZE);
  const batches: Batch[] = [],
    history: Point[] = [];
  const total = Math.ceil(c.maxRuns / c.batchSize);
  let runs = 0,
    advance = 0,
    converged = false;
  const execute = o.execute ?? (async (ix: number[]) => ix.map((k) => runBatch(i, c, k)));
  const saved = new Map(o.resume?.batches.map((b) => [b.index, b]));
  let stopReason: SimResult["stopReason"] = "budget";
  outer: while (batches.length < total) {
    if (o.signal?.aborted) {
      stopReason = "cancelled";
      break;
    }
    const next = Array.from(
      { length: Math.max(1, c.parallel) },
      (_, k) => batches.length + k,
    ).filter((k) => k < total);
    const fresh = new Map(
      (await execute(next.filter((k) => !saved.has(k)))).map((b) => [b.index, b]),
    );
    for (const k of next) {
      const b = saved.get(k) ?? fresh.get(k);
      if (!b) throw new Error(`Batch ${k} was not returned`);
      batches.push(b);
      runs += b.iterations;
      advance += b.advanceHome ?? 0;
      for (let j = 0; j < grid.length; j++) grid[j]! += b.grid[j]!;
      if (firstHalf && b.firstHalf)
        for (let j = 0; j < grid.length; j++) firstHalf[j]! += b.firstHalf[j]!;
      const m = markets(grid, runs);
      const before = history.at(-1);
      const point: Point = {
        ...Object.fromEntries(HEADLINE.map((key) => [key, m[key]!])),
        n: runs,
        halfWidth: Math.max(
          ...HEADLINE.map((key) => (([lo, hi]) => (hi - lo) / 2)(wilson(m[key]!, runs))),
        ),
        drift: before ? Math.max(...HEADLINE.map((key) => Math.abs(m[key]! - before[key]!))) : 1,
      };
      history.push(point);
      o.onProgress?.(point, batches.length);
      if (runs >= c.minRuns && point.halfWidth <= c.tolerance && point.drift <= c.tolerance / 2) {
        converged = true;
        stopReason = "converged";
        break outer; // later batches of this wave are discarded, so parallelism changes nothing
      }
    }
    await new Promise((r) => setTimeout(r, 0)); // lets cancellation and timeouts run
  }
  return {
    runs,
    grid,
    firstHalf,
    advanceHome: c.knockout && runs ? advance / runs : null,
    batches,
    history,
    converged,
    stopReason,
  };
}

/** z-score of the batch-to-batch chi-square statistic; large values mean unstable batches. */
export function batchDispersion(batches: Batch[], grid: Uint32Array, runs: number) {
  if (batches.length < 3) return 0;
  const overall = markets(grid, runs),
    each = batches.map((b) => ({ n: b.iterations, m: markets(b.grid, b.iterations) }));
  return Math.max(
    ...HEADLINE.map((k) => {
      const p = overall[k]!;
      if (p <= 0 || p >= 1) return 0;
      const chi = each.reduce((s, b) => s + ((b.m[k]! - p) ** 2 * b.n) / (p * (1 - p)), 0);
      return (chi - (each.length - 1)) / Math.sqrt(2 * (each.length - 1));
    }),
  );
}
