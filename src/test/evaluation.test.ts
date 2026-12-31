import { describe, expect, it } from "vitest";
import { brierByPeriod } from "@/app/evaluation";

const row = (kickoff_at: string, p: number, y: number) => ({
  model_version: "poisson-v2",
  is_backtest: true,
  kickoff_at,
  p,
  p_base: 0.5,
  y,
});

describe("brierByPeriod", () => {
  it("scores fitted and unseen periods separately", () => {
    const out = brierByPeriod([
      row("2026-09-30T12:00:00+00:00", 0.8, 1),
      row("2026-10-02T12:00:00+00:00", 0.8, 0),
      row("2026-10-03T12:00:00+00:00", 0.6, 1),
    ]);
    expect(out.map((r) => [r.period, r.n])).toEqual([
      ["Before October 2026", 1],
      ["October 2026 onwards", 2],
    ]);
    expect(out[0]?.brier).toBeCloseTo(0.04);
    expect(out[1]?.brier).toBeCloseTo(0.4);
    expect(out[1]?.base).toBeCloseTo(0.25);
  });
});
