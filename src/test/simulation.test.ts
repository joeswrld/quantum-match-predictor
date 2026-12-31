import { describe, expect, it } from "vitest";
import {
  DEFAULTS,
  handicaps,
  markets,
  runBatch,
  runSimulation,
  wilson,
  rng,
  poissonSample,
  type SimConfig,
} from "../../supabase/functions/simulate/core";
import { analytic, pmf } from "../../supabase/functions/simulate/verify";
import {
  AGENTS,
  SCENARIOS,
  exploreScenarios,
  orchestrate,
  simulateFixture,
  type Agent,
} from "../../supabase/functions/simulate/agents";

const input = { lambdaHome: 1.55, lambdaAway: 1.0 };
const source = { lambdaHome: 1.55, lambdaAway: 1.0 };
const cfg = (c: Partial<SimConfig> = {}): SimConfig => ({ ...DEFAULTS, ...c });
const models = ["independent", "bivariate", "dixon-coles"] as const;

describe("distributions", () => {
  it("has an accurate Poisson pmf and sampler", () => {
    expect(pmf(2, 0)).toBeCloseTo(Math.exp(-2), 12);
    expect(pmf(2, 3)).toBeCloseTo((8 / 6) * Math.exp(-2), 12);
    const r = rng("p");
    let sum = 0,
      sq = 0;
    for (let i = 0; i < 100000; i++) {
      const k = poissonSample(2.3, r);
      sum += k;
      sq += k * k;
    }
    expect(sum / 1e5).toBeCloseTo(2.3, 1);
    expect(sq / 1e5 - (sum / 1e5) ** 2).toBeCloseTo(2.3, 1);
  });
  it.each(models)("%s simulation matches its analytical value within tolerance", (model) => {
    const c = cfg({ model, minRuns: 100000, maxRuns: 100000 });
    return runSimulation(input, c).then((s) => {
      const m = markets(s.grid, s.runs),
        exact = analytic(input, c);
      for (const k of Object.keys(exact.markets).filter((k) => !k.startsWith("expected"))) {
        const p = exact.markets[k]!;
        expect(Math.abs(m[k]! - p), k).toBeLessThan(5 * Math.sqrt((p * (1 - p)) / s.runs) + 1e-9);
      }
    });
  });
  it("matches the Day 3 Dixon-Coles 1X2 for a stored prediction", () => {
    const e = analytic(
      { lambdaHome: 1.55652036668397, lambdaAway: 1.00246462038883 },
      cfg(),
    ).markets;
    expect(e["home"]).toBeCloseTo(0.492217299623, 5);
    expect(e["draw"]).toBeCloseTo(0.273564122277, 5);
  });
  it("produces many different scorelines", () => {
    const b = runBatch({ lambdaHome: 2.5, lambdaAway: 2 }, cfg({ batchSize: 20000 }), 0);
    expect(b.grid.filter(Boolean).length).toBeGreaterThan(40);
  });
});

describe("reproducibility and convergence", () => {
  it("repeats exactly for the same seed, at any parallelism, and differs for another seed", async () => {
    const a = await runSimulation(input, cfg()),
      b = await runSimulation(input, cfg({ parallel: 6 }));
    const other = await runSimulation(input, cfg({ seed: "other" }));
    expect(b.grid).toEqual(a.grid);
    expect(b.runs).toBe(a.runs);
    expect(other.grid).not.toEqual(a.grid);
  });
  it("runs at least 10,000 and needs more for balanced matches than lopsided ones", async () => {
    const even = await runSimulation({ lambdaHome: 1.3, lambdaAway: 1.3 }, cfg());
    const loose = await runSimulation(
      { lambdaHome: 1.3, lambdaAway: 1.3 },
      cfg({ tolerance: 0.02 }),
    );
    const lopsided = await runSimulation({ lambdaHome: 6, lambdaAway: 0.1 }, cfg());
    expect(loose.runs).toBe(10000);
    expect(even.converged).toBe(true);
    expect(even.runs).toBeGreaterThan(lopsided.runs);
    expect(even.runs).toBeLessThan(100000);
  });
  it("reports an exhausted budget", async () => {
    const s = await runSimulation(input, cfg({ maxRuns: 12000 }));
    expect([s.runs, s.converged, s.stopReason]).toEqual([12000, false, "budget"]);
  });
  it("can be cancelled and resumed to the same result", async () => {
    const stop = new AbortController();
    const part = await runSimulation(input, cfg(), {
      signal: stop.signal,
      onProgress: (_, n) => n === 3 && stop.abort(),
    });
    expect([part.stopReason, part.runs]).toEqual(["cancelled", 6000]);
    const resumed = await runSimulation(input, cfg(), { resume: part });
    expect(resumed.grid).toEqual((await runSimulation(input, cfg())).grid);
  });
  it("gives Wilson intervals with about 95% coverage", () => {
    const r = rng("coverage");
    let inside = 0;
    for (let t = 0; t < 2000; t++) {
      let hits = 0;
      for (let i = 0; i < 500; i++) if (r() < 0.3) hits++;
      const [lo, hi] = wilson(hits / 500, 500);
      if (lo <= 0.3 && hi >= 0.3) inside++;
    }
    expect(inside / 2000).toBeGreaterThan(0.93);
    expect(inside / 2000).toBeLessThan(0.97);
  });
});

describe("markets and edge cases", () => {
  it("normalises every market", async () => {
    const s = await runSimulation(input, cfg());
    const m = markets(s.grid, s.runs);
    expect(m["home"]! + m["draw"]! + m["away"]!).toBeCloseTo(1, 12);
    expect(m["over_3_5"]! + m["under_3_5"]!).toBeCloseTo(1, 12);
    expect(m["btts_yes"]! + m["btts_no"]!).toBeCloseTo(1, 12);
    for (const h of handicaps(s.grid, s.runs)) expect(h.win + h.push + h.loss).toBeCloseTo(1, 12);
  });
  it("handles zero expected goals", async () => {
    const r = await simulateFixture({ lambdaHome: 0, lambdaAway: 0 });
    expect(r.markets!["draw"]).toBe(1);
    expect(r.status).toBe("VERIFIED_WITH_WARNING");
  });
  it.each([
    [19, 18],
    [7, 0.05],
  ])("handles extreme means %s and %s", async (lambdaHome, lambdaAway) => {
    const r = await simulateFixture({ lambdaHome, lambdaAway });
    expect(r.status).toBe("VERIFIED_WITH_WARNING");
    expect(r.checks.filter((c) => c.status === "fail")).toEqual([]);
  });
  it.each([
    [null, 1],
    [-1, 1],
    [NaN, 1],
    [Infinity, 1],
    [25, 1],
  ])("rejects %s / %s", async (lambdaHome, lambdaAway) => {
    const r = await simulateFixture({ lambdaHome, lambdaAway: lambdaAway as number });
    expect([r.status, r.final, r.runs]).toEqual(["INSUFFICIENT_DATA", null, 0]);
  });
  it("labels small runs as insufficient and withholds the final figure", async () => {
    const r = await simulateFixture(source, { minRuns: 100, maxRuns: 500, batchSize: 100 });
    expect([r.status, r.final]).toEqual(["INSUFFICIENT_SIMULATIONS", null]);
  });
  it("adds first-half and knockout markets without changing the full-time result", async () => {
    const plain = await simulateFixture(source);
    const extra = await simulateFixture(source, { firstHalfShare: 0.45, knockout: true });
    expect(extra.checksum).toBe(plain.checksum);
    expect(extra.firstHalf!["expected_total"]).toBeCloseTo(0.45 * 2.55, 1);
    expect(extra.advanceHome).toBeGreaterThan(extra.markets!["home"]!);
    expect(plain.firstHalf).toBeNull();
  });
});

describe("agents and verification", () => {
  it("runs all eight agents and verifies a normal fixture", async () => {
    const r = await simulateFixture(source);
    expect(r.executions.map((e) => e.status)).toEqual(Array(8).fill("completed"));
    expect(["VERIFIED", "VERIFIED_WITH_WARNING"]).toContain(r.status);
    expect(r.final).toEqual(r.markets);
    expect(r.scenarios).toHaveLength(SCENARIOS.length);
  });
  it("detects a tampered probability and refuses to verify", async () => {
    const agents = AGENTS.map((a): Agent =>
      a.id !== "probability"
        ? a
        : {
            ...a,
            run: async (ctx) => {
              const out = await a.run(ctx);
              (out.output["markets"] as Record<string, number>)["home"]! += 0.05;
              return out;
            },
          },
    );
    const r = await simulateFixture(source, {}, {}, agents);
    expect([r.status, r.final]).toEqual(["FAILED", null]);
    expect(r.checks.filter((c) => c.status === "fail").map((c) => c.name)).toContain(
      "1X2 sums to 1",
    );
  });
  it("detects expected goals that do not follow from the stored inputs", async () => {
    const inputs = { mh: 1.4, ma: 1.2, hha: 1, hhd: 1, aaa: 1, aad: 1, gamma: 0.3 };
    const r = await simulateFixture({ ...source, inputs });
    expect(r.status).toBe("FAILED");
  });
  const dummy = (id: string, run: Agent["run"], deps: string[] = []): Agent => ({
    id,
    name: id,
    version: "1",
    role: "",
    rule: "",
    deps,
    timeoutMs: 30,
    retries: 1,
    produces: ["x"],
    run,
  });
  const base = { input, config: cfg(), source, options: {} };
  it("retries, times out, skips dependants and keeps others running", async () => {
    let calls = 0;
    const [flaky, slow, child, ok, bad] = await orchestrate(
      [
        dummy("flaky", () => {
          if (!calls++) throw new Error("once");
          return { output: { x: 1 }, confidence: 1 };
        }),
        dummy("slow", () => new Promise(() => {})),
        dummy("child", () => ({ output: { x: 1 }, confidence: 1 }), ["slow"]),
        dummy(
          "ok",
          ({ read }) => ({ output: { x: read<{ x: number }>("flaky").x + 1 }, confidence: 1 }),
          ["flaky"],
        ),
        dummy("bad", () => ({ output: {}, confidence: 1 })),
      ],
      base,
    );
    expect([flaky!.status, flaky!.attempts]).toEqual(["completed", 2]);
    expect(slow!.status).toBe("timeout");
    expect(child!.status).toBe("skipped");
    expect(ok!.output).toEqual({ x: 2 });
    expect(bad!.error).toContain("missing x");
  });
  it("fails the run when the verification agent dies", async () => {
    const agents = AGENTS.map((a) =>
      a.id === "verification"
        ? {
            ...a,
            run: () => {
              throw new Error("crash");
            },
          }
        : a,
    );
    const r = await simulateFixture(source, {}, {}, agents);
    expect([r.status, r.final]).toEqual(["FAILED", null]);
  });
  it("describes scenarios as hypothetical and moves probabilities the right way", () => {
    const s = exploreScenarios(input, "s");
    expect(s.every((x) => x.likelihood === null && x.assumption)).toBe(true);
    expect(s.find((x) => x.id === "red_home")!.impact["home"]).toBeLessThan(0);
    expect(s.find((x) => x.id === "high_scoring")!.impact["over_2_5"]).toBeGreaterThan(0);
  });
});
