import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReportView } from "@/app/report";
import { clean, form, type Side } from "@/app/recent";
import { simulateFixture } from "../../supabase/functions/simulate/agents";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

describe("Simulation laboratory", () => {
  it("renders a real report with all four estimates", async () => {
    const r = await simulateFixture({ lambdaHome: 1.5, lambdaAway: 1.1 });
    render(<ReportView r={{ ...r, seed: r.config.seed }} />);
    expect(screen.getByText("Final verified")).toBeInTheDocument();
    expect(screen.getByLabelText("Scoreline heatmap")).toBeInTheDocument();
    expect(
      screen.getByText(
        `Verification report: ${r.checks.length} of ${r.checks.length} checks passed`,
      ),
    ).toBeInTheDocument();
  });
  it("withholds the final figure when a run is not verified", async () => {
    const r = await simulateFixture({ lambdaHome: 1.5, lambdaAway: 1.1 }, { maxRuns: 10000 });
    render(<ReportView r={{ ...r, seed: "s" }} />);
    expect(screen.getAllByText("Withheld")).toHaveLength(4);
  });
  it("summarises earlier matches from the team's own side", () => {
    const s: Side = {
      team: "a",
      stats: [],
      goals: [],
      lineups: [],
      games: [
        {
          id: "1",
          kickoff_at: "",
          home_team_id: "a",
          match_results: { home_score: 2, away_score: 0 },
        },
        {
          id: "2",
          kickoff_at: "",
          home_team_id: "b",
          match_results: [{ home_score: 1, away_score: 1 }],
        },
      ],
    };
    expect(form(s)["Won, drawn, lost"]).toBe("1 / 1 / 0");
    expect(form(s)["Goals scored per match"]).toBe("1.50");
    expect(clean("O&apos;Brien")).toBe("O’Brien");
  });
});
