// Agent runtime, the eight agents and the scenario engine. See docs/simulation-engine.md.
import {
  DEFAULTS,
  ENGINE_VERSION,
  HEADLINE,
  SIZE,
  batchDispersion,
  forEachCell,
  handicaps,
  hash,
  invalid,
  markets,
  rng,
  poissonSample,
  runBatch,
  runSimulation,
  standardError,
  wilson,
  type Markets,
  type Options,
  type SimConfig,
  type SimInput,
  type SimResult,
} from "./core.ts";
import { analytic, pmf } from "./verify.ts";

export type Status =
  | "VERIFIED"
  | "VERIFIED_WITH_WARNING"
  | "FAILED"
  | "INSUFFICIENT_DATA"
  | "INSUFFICIENT_SIMULATIONS";
/** The Day 3 prediction the run starts from. */
export type Source = {
  lambdaHome: number | null;
  lambdaAway: number | null;
  pHome?: number | null;
  pDraw?: number | null;
  pAway?: number | null;
  pOver15Dc?: number | null;
  completeness?: number | null;
  inputs?: Record<string, unknown> | null;
};
export type Check = {
  name: string;
  status: "pass" | "warn" | "fail";
  observed: number;
  expected: number;
  tolerance: number;
  detail: string;
};

export type Ctx = {
  input: SimInput;
  config: SimConfig;
  source: Source;
  signal: AbortSignal;
  options: Options;
  /** A private copy of a finished dependency's output: the only way agents communicate. */
  read: <T>(agent: string) => T;
  log: (message: string) => void;
};
export type Agent = {
  id: string;
  name: string;
  version: string;
  role: string;
  rule: string; // how the result and its confidence are judged
  deps: string[];
  optional?: boolean; // runs even if a dependency failed
  timeoutMs: number;
  retries: number;
  produces: string[]; // output schema: keys that must be present
  run: (
    ctx: Ctx,
  ) =>
    | Promise<{ output: Record<string, unknown>; confidence: number }>
    | { output: Record<string, unknown>; confidence: number };
};
export type Execution = {
  agentId: string;
  version: string;
  status: "completed" | "failed" | "timeout" | "skipped";
  attempts: number;
  durationMs: number;
  confidence: number | null;
  output: Record<string, unknown> | null;
  logs: string[];
  error: string | null;
};

/** Runs every agent whose dependencies are settled, concurrently, with timeout and retry. */
export async function orchestrate(
  agents: Agent[],
  base: Pick<Ctx, "input" | "config" | "source" | "options">,
  onExecution?: (e: Execution) => void,
) {
  const done = new Map<string, Execution>();
  const pending = new Set(agents);
  const execute = async (agent: Agent): Promise<Execution> => {
    const logs: string[] = [],
      started = Date.now();
    const result = (
      status: Execution["status"],
      attempts: number,
      extra: Partial<Execution>,
    ): Execution => ({
      agentId: agent.id,
      version: agent.version,
      status,
      attempts,
      durationMs: Date.now() - started,
      confidence: null,
      output: null,
      logs,
      error: null,
      ...extra,
    });
    const missing = agent.deps.filter((d) => done.get(d)?.status !== "completed");
    if (missing.length && !agent.optional)
      return result("skipped", 0, { error: `Waiting on failed agent: ${missing.join(", ")}` });
    let error = "",
      status: "failed" | "timeout" = "failed";
    for (let attempt = 1; attempt <= agent.retries + 1; attempt++) {
      const abort = new AbortController();
      const stop = () => abort.abort();
      base.options.signal?.addEventListener("abort", stop);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        logs.push(`attempt ${attempt} started`);
        const work = Promise.resolve().then(() =>
          agent.run({
            ...base,
            signal: abort.signal,
            read: <T>(id: string) => {
              if (!agent.deps.includes(id)) throw new Error(`${agent.id} did not declare ${id}`);
              const e = done.get(id);
              if (e?.status !== "completed") throw new Error(`${id} has no result`);
              return structuredClone(e.output) as T;
            },
            log: (m) => logs.push(m),
          }),
        );
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            status = "timeout";
            abort.abort();
            reject(new Error(`Timed out after ${agent.timeoutMs} ms`));
          }, agent.timeoutMs);
        });
        const { output, confidence } = await Promise.race([work, timeout]);
        const absent = agent.produces.filter((k) => output[k] === undefined);
        if (absent.length) throw new Error(`Output is missing ${absent.join(", ")}`);
        logs.push("completed");
        return result("completed", attempt, {
          output,
          confidence: Math.min(1, Math.max(0, confidence)),
        });
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        logs.push(error);
        if (base.options.signal?.aborted) return result("failed", attempt, { error: "Cancelled" });
      } finally {
        clearTimeout(timer);
        base.options.signal?.removeEventListener("abort", stop);
      }
    }
    return result(status, agent.retries + 1, { error });
  };
  while (pending.size) {
    const ready = [...pending].filter((a) => a.deps.every((d) => done.has(d)));
    if (!ready.length) throw new Error("Agent dependencies form a cycle or name an unknown agent");
    await Promise.all(
      ready.map(async (a) => {
        pending.delete(a);
        const e = await execute(a);
        done.set(a.id, e);
        onExecution?.(e);
      }),
    );
  }
  return agents.map((a) => done.get(a.id)!);
}

// ---- scenarios ------------------------------------------------------------------------------
type Event = "early_goal" | "late_goal" | "red_home" | "red_away";
export type ScenarioSpec = {
  id: string;
  name: string;
  home: number;
  away: number;
  event?: Event;
  minute?: number;
  assumption: string;
};
export const SCENARIOS: ScenarioSpec[] = [
  {
    id: "strong_home",
    name: "Strong home advantage",
    home: 1.15,
    away: 0.9,
    assumption: "Home goals +15%, away goals -10%",
  },
  {
    id: "weak_home",
    name: "Weak home advantage",
    home: 0.9,
    away: 1.1,
    assumption: "Home goals -10%, away goals +10%",
  },
  {
    id: "high_scoring",
    name: "High-scoring match",
    home: 1.3,
    away: 1.3,
    assumption: "Both sides +30%",
  },
  {
    id: "low_scoring",
    name: "Low-scoring match",
    home: 0.7,
    away: 0.7,
    assumption: "Both sides -30%",
  },
  {
    id: "defensive",
    name: "Defensive match",
    home: 0.85,
    away: 0.75,
    assumption: "Home -15%, away -25%: the visitors sit deep",
  },
  {
    id: "attacking",
    name: "Attacking match",
    home: 1.15,
    away: 1.25,
    assumption: "Home +15%, away +25%: the visitors press",
  },
  {
    id: "early_goal",
    name: "Early goal",
    home: 1,
    away: 1,
    event: "early_goal",
    minute: 10,
    assumption: "A goal at 10'; then the leader scores 10% less and the other side 10% more",
  },
  {
    id: "late_goal",
    name: "Late goal",
    home: 1,
    away: 1,
    event: "late_goal",
    minute: 80,
    assumption: "Normal rates to 80', then exactly one more goal",
  },
  {
    id: "red_home",
    name: "Home red card",
    home: 1,
    away: 1,
    event: "red_home",
    minute: 30,
    assumption: "Home sent off at 30': home rate -30%, away rate +30% afterwards",
  },
  {
    id: "red_away",
    name: "Away red card",
    home: 1,
    away: 1,
    event: "red_away",
    minute: 30,
    assumption: "Away sent off at 30': away rate -30%, home rate +30% afterwards",
  },
  {
    id: "home_slump",
    name: "Home performance drops",
    home: 0.75,
    away: 1,
    assumption: "Home goals -25%",
  },
  {
    id: "away_surge",
    name: "Away attack improves",
    home: 1,
    away: 1.3,
    assumption: "Away goals +30%",
  },
];

function scenarioGrid(i: SimInput, s: ScenarioSpec | null, seed: string, n: number) {
  const r = rng(seed),
    grid = new Uint32Array(SIZE * SIZE);
  const lh = i.lambdaHome * (s?.home ?? 1),
    la = i.lambdaAway * (s?.away ?? 1);
  const share = lh + la > 0 ? lh / (lh + la) : 0.5,
    f = (s?.minute ?? 90) / 90;
  for (let k = 0; k < n; k++) {
    let h: number, a: number;
    if (s?.event === "early_goal") {
      const home = r() < share;
      h = (home ? 1 : 0) + poissonSample(lh * (1 - f) * (home ? 0.9 : 1.1), r);
      a = (home ? 0 : 1) + poissonSample(la * (1 - f) * (home ? 1.1 : 0.9), r);
    } else if (s?.event === "late_goal") {
      h = poissonSample(lh * f, r);
      a = poissonSample(la * f, r);
      if (r() < share) h++;
      else a++;
    } else if (s?.event) {
      const home = s.event === "red_home";
      h = poissonSample(lh * f, r) + poissonSample(lh * (1 - f) * (home ? 0.7 : 1.3), r);
      a = poissonSample(la * f, r) + poissonSample(la * (1 - f) * (home ? 1.3 : 0.7), r);
    } else {
      h = poissonSample(lh, r);
      a = poissonSample(la, r);
    }
    grid[Math.min(h, SIZE - 1) * SIZE + Math.min(a, SIZE - 1)]!++;
  }
  return grid;
}

const SHOWN = ["home", "draw", "away", "over_2_5", "btts_yes", "expected_total"];
export const topScores = (grid: ArrayLike<number>, n: number, count = 10) => {
  const all: { home: number; away: number; p: number }[] = [];
  forEachCell(grid, (home, away, v) => all.push({ home, away, p: v / n }));
  return all.sort((a, b) => b.p - a.p || a.home - b.home || a.away - b.away).slice(0, count);
};

export function exploreScenarios(i: SimInput, seed: string, n = 10000) {
  // same seed everywhere, so differences come from the assumptions more than from chance
  const base = markets(scenarioGrid(i, null, `${seed}|scenario`, n), n);
  return SCENARIOS.map((s) => {
    const grid = scenarioGrid(i, s, `${seed}|scenario`, n),
      m = markets(grid, n);
    return {
      id: s.id,
      name: s.name,
      assumption: s.assumption,
      parameters: {
        homeMultiplier: s.home,
        awayMultiplier: s.away,
        event: s.event ?? null,
        minute: s.minute ?? null,
      },
      likelihood: null as number | null, // no data to estimate how likely the scenario is
      runs: n,
      outcomes: Object.fromEntries(SHOWN.map((k) => [k, m[k]!])),
      impact: Object.fromEntries(SHOWN.map((k) => [k, m[k]! - base[k]!])),
      topScores: topScores(grid, n, 5),
    };
  });
}
export type Scenario = ReturnType<typeof exploreScenarios>[number];

// ---- agents ---------------------------------------------------------------------------------
type Sim = SimResult & { dispersion: number };
type Anomaly = { code: string; severity: "info" | "warning"; message: string };

const check = (
  name: string,
  observed: number,
  expected: number,
  tolerance: number,
  detail = "",
  warnOnly = false,
): Check => ({
  name,
  observed,
  expected,
  tolerance,
  detail,
  status: Math.abs(observed - expected) <= tolerance ? "pass" : warnOnly ? "warn" : "fail",
});

/** Simulated market against its analytical value: warns beyond 3.5 standard errors, fails beyond 5. */
function zCheck(name: string, observed: number, expected: number, n: number): Check {
  const se = Math.sqrt(Math.max(expected * (1 - expected), 1e-6) / n),
    z = Math.abs(observed - expected) / se;
  return {
    name,
    observed,
    expected,
    tolerance: 5 * se + 1e-9,
    detail: `z = ${z.toFixed(2)}`,
    status: z <= 3.5 ? "pass" : z <= 5 ? "warn" : "fail",
  };
}

const agent = (a: Omit<Agent, "version" | "retries" | "timeoutMs"> & Partial<Agent>): Agent => ({
  version: "1.0.0",
  retries: 1,
  timeoutMs: 20000,
  ...a,
});

export const AGENTS: Agent[] = [
  agent({
    id: "scoreline",
    name: "Scoreline Agent",
    role: "Simulates match scorelines until the estimates converge",
    deps: [],
    rule: "Confidence 1 if converged, otherwise tolerance / achieved half-width",
    produces: ["sim", "top"],
    timeoutMs: 60000,
    run: async ({ input, config, options, signal, log }) => {
      const sim = await runSimulation(input, config, { ...options, signal });
      if (sim.stopReason === "cancelled") throw new Error("Cancelled");
      log(`${sim.runs} simulations, ${sim.stopReason}`);
      return {
        output: {
          sim: { ...sim, dispersion: batchDispersion(sim.batches, sim.grid, sim.runs) },
          top: topScores(sim.grid, sim.runs),
        },
        confidence: sim.converged ? 1 : config.tolerance / (sim.history.at(-1)?.halfWidth ?? 1),
      };
    },
  }),
  agent({
    id: "goals",
    name: "Goal Distribution Agent",
    role: "Tests simulated home and away goals against Poisson marginals",
    deps: ["scoreline"],
    rule: "Chi-square goodness of fit per side; confidence falls as its z-score exceeds 2",
    produces: ["home", "away", "zHome", "zAway"],
    run: ({ input, read }) => {
      const { sim } = read<{ sim: Sim }>("scoreline");
      const side = (which: 0 | 1, l: number) => {
        const counts = Array.from({ length: SIZE }, () => 0);
        forEachCell(sim.grid, (h, a, v) => (counts[which ? a : h]! += v));
        let chi = 0,
          bins = 0,
          seen = 0,
          expectedSeen = 0;
        for (let k = 0; k < SIZE - 1; k++) {
          const e = pmf(l, k) * sim.runs;
          if (e < 5) continue; // small cells are pooled below
          chi += (counts[k]! - e) ** 2 / e;
          bins++;
          seen += counts[k]!;
          expectedSeen += e;
        }
        const rest = sim.runs - expectedSeen;
        if (rest >= 5) {
          chi += (sim.runs - seen - rest) ** 2 / rest;
          bins++;
        }
        const df = Math.max(1, bins - 1);
        return {
          z: (chi - df) / Math.sqrt(2 * df),
          distribution: Array.from({ length: 8 }, (_, k) => ({
            goals: k,
            simulated: counts[k]! / sim.runs,
            poisson: pmf(l, k),
          })),
        };
      };
      const h = side(0, input.lambdaHome),
        a = side(1, input.lambdaAway);
      return {
        output: { home: h.distribution, away: a.distribution, zHome: h.z, zAway: a.z },
        confidence: 1 - Math.max(0, Math.max(h.z, a.z) - 2) / 4,
      };
    },
  }),
  agent({
    id: "probability",
    name: "Probability Agent",
    role: "Counts every betting market from the simulated scores",
    deps: ["scoreline"],
    rule: "All probabilities in [0,1] and complements sum to 1",
    produces: ["markets", "handicaps", "firstHalf"],
    run: ({ config, read }) => {
      const { sim } = read<{ sim: Sim }>("scoreline");
      const m = markets(sim.grid, sim.runs);
      let firstHalf: Record<string, number> | null = null;
      if (sim.firstHalf) {
        const f = markets(sim.firstHalf, sim.runs);
        firstHalf = Object.fromEntries(
          [
            "home",
            "draw",
            "away",
            "over_0_5",
            "over_1_5",
            "home_over_0_5",
            "away_over_0_5",
            "expected_total",
          ].map((k) => [k, f[k]!]),
        );
      }
      return {
        output: {
          markets: m,
          handicaps: handicaps(sim.grid, sim.runs),
          firstHalf,
          firstHalfShare: config.firstHalfShare,
          advanceHome: sim.advanceHome,
        },
        confidence: Math.abs(m["home"]! + m["draw"]! + m["away"]! - 1) < 1e-9 ? 1 : 0,
      };
    },
  }),
  agent({
    id: "statistics",
    name: "Statistical Agent",
    role: "Intervals, standard errors, variance and convergence",
    deps: ["scoreline", "probability"],
    rule: "95% Wilson intervals; batch chi-square z above 4 counts as unstable",
    produces: ["intervals", "standardErrors", "variance", "converged"],
    run: ({ read }) => {
      const { sim } = read<{ sim: Sim }>("scoreline");
      const { markets: m } = read<{ markets: Markets }>("probability");
      const keys = Object.keys(m).filter((k) => !k.startsWith("expected"));
      let mh = 0,
        ma = 0,
        mt = 0;
      forEachCell(sim.grid, (h, a, v) => {
        mh += (h - m["expected_home"]!) ** 2 * v;
        ma += (a - m["expected_away"]!) ** 2 * v;
        mt += (h + a - m["expected_total"]!) ** 2 * v;
      });
      return {
        output: {
          intervals: Object.fromEntries(keys.map((k) => [k, wilson(m[k]!, sim.runs)])),
          standardErrors: Object.fromEntries(keys.map((k) => [k, standardError(m[k]!, sim.runs)])),
          variance: { home: mh / sim.runs, away: ma / sim.runs, total: mt / sim.runs },
          converged: sim.converged,
          stopReason: sim.stopReason,
          dispersion: sim.dispersion,
          halfWidth: sim.history.at(-1)!.halfWidth,
        },
        confidence: sim.converged && sim.dispersion <= 4 ? 1 : 0.5,
      };
    },
  }),
  agent({
    id: "scenario",
    name: "Scenario Agent",
    role: "Explores hypothetical match conditions",
    deps: [],
    rule: "Assumptions are labelled; no likelihood is claimed",
    produces: ["scenarios"],
    run: ({ input, config }) => ({
      output: { scenarios: exploreScenarios(input, config.seed) },
      confidence: 1,
    }),
  }),
  agent({
    id: "verification",
    name: "Verification Agent",
    role: "Recalculates the results analytically and checks invariants",
    deps: ["scoreline", "probability", "statistics"],
    rule: "Any failed check fails the run",
    produces: ["checks", "analytic"],
    run: ({ input, config, source, read }) => {
      const { sim } = read<{ sim: Sim }>("scoreline");
      const { markets: m, handicaps: ah } = read<{
        markets: Markets;
        handicaps: ReturnType<typeof handicaps>;
      }>("probability");
      const { intervals } = read<{ intervals: Record<string, [number, number]> }>("statistics");
      const exact = analytic(input, config),
        n = sim.runs,
        checks: Check[] = [];
      const x = source.inputs as Record<string, number> | null | undefined;
      if (
        x &&
        ["mh", "ma", "hha", "hhd", "aaa", "aad", "gamma"].every((k) => Number.isFinite(x[k]))
      ) {
        checks.push(
          check(
            "Home expected goals recomputed",
            input.lambdaHome,
            x["mh"]! * (x["hha"]! * x["aad"]!) ** x["gamma"]! * (x["fh"] ?? 1),
            1e-6,
          ),
        );
        checks.push(
          check(
            "Away expected goals recomputed",
            input.lambdaAway,
            x["ma"]! * (x["aaa"]! * x["hhd"]!) ** x["gamma"]! * (x["fa"] ?? 1),
            1e-6,
          ),
        );
      }
      checks.push(
        check(
          "Expected goals are not negative",
          Math.min(input.lambdaHome, input.lambdaAway, 0),
          0,
          0,
        ),
      );
      for (const k of [
        "home",
        "draw",
        "away",
        "over_0_5",
        "over_1_5",
        "over_2_5",
        "over_3_5",
        "over_4_5",
        "over_5_5",
        "btts_yes",
        "home_over_0_5",
        "away_over_0_5",
      ])
        checks.push(zCheck(`Monte Carlo vs analytic: ${k}`, m[k]!, exact.markets[k]!, n));
      for (const s of topScores(sim.grid, n, 5))
        checks.push(zCheck(`Scoreline ${s.home}-${s.away}`, s.p, exact.score(s.home, s.away), n));
      for (const h of ah.filter((h) => [-1.5, -0.25, 0.5].includes(h.line)))
        checks.push(zCheck(`Asian handicap ${h.line} win`, h.win, exact.handicapWin(h.line), n));
      checks.push(check("1X2 sums to 1", m["home"]! + m["draw"]! + m["away"]!, 1, 1e-9));
      checks.push(
        check(
          "Analytic 1X2 sums to 1",
          exact.markets["home"]! + exact.markets["draw"]! + exact.markets["away"]!,
          1,
          1e-6,
        ),
      );
      for (let g = 0; g <= 5; g++)
        checks.push(
          check(`Over + under ${g}.5 = 1`, m[`over_${g}_5`]! + m[`under_${g}_5`]!, 1, 1e-9),
        );
      checks.push(check("BTTS yes + no = 1", m["btts_yes"]! + m["btts_no"]!, 1, 1e-9));
      const probabilities = Object.entries(m).filter(([k]) => !k.startsWith("expected"));
      checks.push(
        check(
          "Probabilities outside [0,1]",
          probabilities.filter(([, p]) => !(p >= -1e-12 && p <= 1 + 1e-12)).length,
          0,
          0,
        ),
      );
      // aggregation: batches re-added here must give the grid and the iteration count
      let total = 0,
        mismatched = 0;
      for (let j = 0; j < sim.grid.length; j++) {
        total += sim.grid[j]!;
        if (sim.batches.reduce((s, b) => s + b.grid[j]!, 0) !== sim.grid[j]) mismatched++;
      }
      checks.push(check("Score grid holds every simulation", total, n, 0));
      checks.push(check("Cells that differ from the sum of batches", mismatched, 0, 0));
      const again = runBatch(input, config, 0);
      checks.push(
        check(
          "Same seed reproduces batch 0",
          again.grid.filter((v, j) => v !== sim.batches[0]!.grid[j]).length,
          0,
          0,
        ),
      );
      for (const k of HEADLINE) {
        const [lo, hi] = intervals[k]!,
          p = m[k]!;
        checks.push(
          check(
            `Interval for ${k} contains the estimate`,
            p < lo - 1e-12 || p > hi + 1e-12 ? 1 : 0,
            0,
            0,
          ),
        );
        if (p > 0.05 && p < 0.95)
          checks.push(
            check(
              `Interval width for ${k}`,
              hi - lo,
              3.92 * Math.sqrt((p * (1 - p)) / n),
              0.02 * (hi - lo),
            ),
          );
      }
      const worst = sim.history.at(-1)!;
      if (sim.converged)
        checks.push(
          check(
            "Converged half-width within tolerance",
            Math.max(0, worst.halfWidth - config.tolerance),
            0,
            0,
          ),
        );
      if (config.model === "dixon-coles" && config.rho === -0.08 && source.pHome != null) {
        for (const [k, v] of [
          ["home", source.pHome],
          ["draw", source.pDraw],
          ["away", source.pAway],
          ["over_1_5", source.pOver15Dc],
        ] as const)
          if (v != null)
            checks.push(
              check(`Stored Day 3 value agrees: ${k}`, v, exact.markets[k]!, 0.002, "", true),
            );
      }
      const failed = checks.filter((c) => c.status === "fail").length;
      return {
        output: { checks, analytic: exact.markets },
        confidence:
          1 - (failed + 0.25 * checks.filter((c) => c.status === "warn").length) / checks.length,
      };
    },
  }),
  agent({
    id: "anomaly",
    name: "Anomaly Detection Agent",
    role: "Flags unusual inputs, unstable sampling and suspicious behaviour",
    deps: ["probability", "statistics", "goals", "scenario"],
    optional: true,
    rule: "Fixed thresholds listed in the documentation",
    produces: ["anomalies"],
    run: ({ input, source, read, log }) => {
      const out: Anomaly[] = [];
      const add = (code: string, message: string, severity: Anomaly["severity"] = "warning") =>
        out.push({ code, severity, message });
      for (const [side, l] of [
        ["Home", input.lambdaHome],
        ["Away", input.lambdaAway],
      ] as const)
        if (l > 3.5 || l < 0.25)
          add(
            "unusual_xg",
            `${side} expected goals of ${l.toFixed(2)} are outside the usual 0.25 to 3.5`,
          );
      if ((source.completeness ?? 1) < 0.5)
        add(
          "thin_data",
          `Input data completeness is only ${Math.round(source.completeness! * 100)}%`,
        );
      // tolerates upstream failures: it reports on whatever is available
      const tryRead = <T>(id: string) => {
        try {
          return read<T>(id);
        } catch {
          log(`${id} unavailable`);
          return null;
        }
      };
      const p = tryRead<{ markets: Markets }>("probability");
      if (p && Math.max(p.markets["home"]!, p.markets["away"]!) > 0.85)
        add("lopsided", "One side wins more than 85% of simulations", "info");
      const s = tryRead<{ dispersion: number }>("statistics");
      if (s && s.dispersion > 4)
        add(
          "unstable_batches",
          `Batches disagree more than chance allows (z = ${s.dispersion.toFixed(1)})`,
        );
      const g = tryRead<{ zHome: number; zAway: number }>("goals");
      if (g && Math.max(g.zHome, g.zAway) > 4)
        add("goal_fit", "Simulated goals do not follow the Poisson marginals");
      const sc = tryRead<{ scenarios: Scenario[] }>("scenario");
      const swing = sc && Math.max(...sc.scenarios.map((x) => Math.abs(x.impact["home"]!)));
      if (swing && swing > 0.2)
        add(
          "sensitive",
          `One scenario moves the home win probability by ${Math.round(swing * 100)} points`,
          "info",
        );
      return {
        output: { anomalies: out },
        confidence: 1 - 0.2 * out.filter((a) => a.severity === "warning").length,
      };
    },
  }),
  agent({
    id: "consensus",
    name: "Consensus Agent",
    role: "Compares the estimates and decides the verification status",
    deps: [
      "scoreline",
      "goals",
      "probability",
      "statistics",
      "scenario",
      "verification",
      "anomaly",
    ],
    optional: true,
    rule: "Failed checks or missing core results: FAILED. Not converged: INSUFFICIENT_SIMULATIONS. Any caveat: warning.",
    produces: ["status", "reasons", "disagreement"],
    run: ({ source, config, read }) => {
      const tryRead = <T>(id: string) => {
        try {
          return read<T>(id);
        } catch {
          return null;
        }
      };
      const p = tryRead<{ markets: Markets }>("probability"),
        v = tryRead<{ checks: Check[]; analytic: Markets }>("verification");
      const s = tryRead<{ converged: boolean }>("statistics"),
        an = tryRead<{ anomalies: Anomaly[] }>("anomaly");
      const reasons: string[] = [];
      const disagreement = (["home", "draw", "away"] as const).map((k) => {
        const values = [
          p?.markets[k],
          v?.analytic[k],
          k === "home" ? source.pHome : k === "draw" ? source.pDraw : source.pAway,
        ].filter((x): x is number => x != null);
        return {
          market: k,
          spread: values.length ? Math.max(...values) - Math.min(...values) : null,
        };
      });
      let status: Status = "VERIFIED";
      const failed = v?.checks.filter((c) => c.status === "fail") ?? [];
      if (!p || !v || !s) {
        status = "FAILED";
        reasons.push("A core agent (probability, statistics or verification) produced no result");
      } else if (failed.length) {
        status = "FAILED";
        reasons.push(...failed.map((c) => `Failed: ${c.name}`));
      } else if (!s.converged) {
        status = "INSUFFICIENT_SIMULATIONS";
        reasons.push(`Not converged within ${config.maxRuns} simulations`);
      } else {
        reasons.push(
          ...v.checks.filter((c) => c.status === "warn").map((c) => `Warning: ${c.name}`),
        );
        reasons.push(
          ...(an?.anomalies.filter((a) => a.severity === "warning").map((a) => a.message) ?? [
            "Anomaly checks did not run",
          ]),
        );
        if (!tryRead("goals")) reasons.push("Goal distribution test did not run");
        if (!tryRead("scenario")) reasons.push("Scenarios did not run");
        if (reasons.length) status = "VERIFIED_WITH_WARNING";
      }
      return {
        output: { status, reasons, disagreement },
        confidence: status === "VERIFIED" ? 1 : status === "VERIFIED_WITH_WARNING" ? 0.7 : 0,
      };
    },
  }),
];

export type Report = Awaited<ReturnType<typeof simulateFixture>>;

/** The whole pipeline: validate, run the agents, and release a final figure only if verified. */
export async function simulateFixture(
  source: Source,
  overrides: Partial<SimConfig> = {},
  options: Options = {},
  agents: Agent[] = AGENTS,
  onExecution?: (e: Execution) => void,
) {
  const config: SimConfig = { ...DEFAULTS, ...overrides };
  const started = Date.now();
  const input = { lambdaHome: source.lambdaHome ?? NaN, lambdaAway: source.lambdaAway ?? NaN };
  const problem = invalid(input, config);
  const base = {
    engineVersion: ENGINE_VERSION,
    config,
    input,
    initial: {
      home: source.pHome ?? null,
      draw: source.pDraw ?? null,
      away: source.pAway ?? null,
      over_1_5: source.pOver15Dc ?? null,
    },
  };
  const executions = problem
    ? []
    : await orchestrate(agents, { input, config, source, options }, onExecution);
  const out = <T>(id: string) =>
    (executions.find((e) => e.agentId === id)?.output ?? null) as T | null;
  const sim = out<{ sim: Sim; top: ReturnType<typeof topScores> }>("scoreline");
  const prob = out<{
    markets: Markets;
    handicaps: ReturnType<typeof handicaps>;
    firstHalf: Record<string, number> | null;
    advanceHome: number | null;
  }>("probability");
  const stats = out<{
    intervals: Record<string, [number, number]>;
    standardErrors: Record<string, number>;
    variance: Record<string, number>;
    converged: boolean;
  }>("statistics");
  const ver = out<{ checks: Check[]; analytic: Markets }>("verification");
  const con = out<{
    status: Status;
    reasons: string[];
    disagreement: { market: string; spread: number | null }[];
  }>("consensus");
  const status: Status = problem ? "INSUFFICIENT_DATA" : (con?.status ?? "FAILED");
  const verified = status === "VERIFIED" || status === "VERIFIED_WITH_WARNING";
  const grid = sim?.sim.grid;
  return {
    ...base,
    status,
    reasons: problem
      ? [
          source.lambdaHome == null || source.lambdaAway == null
            ? "No stored expected goals for this fixture"
            : problem,
        ]
      : (con?.reasons ?? ["Consensus agent did not finish"]),
    runs: sim?.sim.runs ?? 0,
    converged: sim?.sim.converged ?? false,
    durationMs: Date.now() - started,
    checksum: grid ? hash(grid.join(",")).toString(16) : null,
    markets: prob?.markets ?? null,
    firstHalf: prob?.firstHalf ?? null,
    advanceHome: prob?.advanceHome ?? null,
    handicaps: prob?.handicaps ?? [],
    heatmap: grid
      ? Array.from({ length: 7 }, (_, h) =>
          Array.from({ length: 7 }, (_, a) => grid[h * SIZE + a]! / sim!.sim.runs),
        )
      : [],
    scorelines: sim?.top ?? [],
    intervals: stats?.intervals ?? {},
    standardErrors: stats?.standardErrors ?? {},
    variance: stats?.variance ?? {},
    history: sim?.sim.history ?? [],
    batches:
      sim?.sim.batches.map((b) => {
        const m = markets(b.grid, b.iterations);
        return {
          index: b.index,
          iterations: b.iterations,
          home: m["home"]!,
          draw: m["draw"]!,
          away: m["away"]!,
          expectedTotal: m["expected_total"]!,
        };
      }) ?? [],
    analytic: ver?.analytic ?? null,
    final: verified ? (prob?.markets ?? null) : null,
    checks: ver?.checks ?? [],
    anomalies: out<{ anomalies: Anomaly[] }>("anomaly")?.anomalies ?? [],
    scenarios: out<{ scenarios: Scenario[] }>("scenario")?.scenarios ?? [],
    goalDistribution: out<{
      home: { goals: number; simulated: number; poisson: number }[];
      away: { goals: number; simulated: number; poisson: number }[];
    }>("goals"),
    disagreement: con?.disagreement ?? [],
    // the sampled arrays are not repeated inside the stored agent outputs
    executions: executions.map((e) => ({
      ...e,
      output:
        e.agentId === "scoreline" && e.output
          ? { runs: sim!.sim.runs, stopReason: sim!.sim.stopReason }
          : e.agentId === "scenario" && e.output
            ? { count: (e.output["scenarios"] as Scenario[]).length }
            : e.output,
    })),
  };
}
