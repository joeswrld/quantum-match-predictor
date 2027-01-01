// Shows one simulation report, whether it was stored by the server or computed in the browser.
import {
  CartesianGrid,
  BarChart,
  Bar as Column,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Legend,
} from "recharts";
import type { Report } from "../../supabase/functions/simulate/agents";
import { pct } from "./math";
import { oddEven } from "./odd-even";
import { Card, Grid, Stats, Table } from "./ui";

export type View = Pick<
  Report,
  | "status"
  | "reasons"
  | "runs"
  | "converged"
  | "durationMs"
  | "input"
  | "initial"
  | "markets"
  | "analytic"
  | "final"
  | "intervals"
  | "heatmap"
  | "scorelines"
  | "handicaps"
  | "history"
  | "goalDistribution"
  | "disagreement"
  | "anomalies"
  | "executions"
  | "checks"
  | "scenarios"
  | "firstHalf"
  | "advanceHome"
> & { seed: string };

const OUTCOMES = [
  ["home", "Home win"],
  ["draw", "Draw"],
  ["away", "Away win"],
  ["over_1_5", "Over 1.5 goals"],
] as const;
const name = (k: string) => k.replace(/_(\d)_5$/, " $1.5").replaceAll("_", " ");
const Chart = ({ children }: { children: React.ReactElement }) => (
  <div className="h-56 w-full">
    <ResponsiveContainer>{children}</ResponsiveContainer>
  </div>
);
const signed = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}`;

export function ReportView({ r }: { r: View }) {
  const m = r.markets;
  const verified = r.status === "VERIFIED" || r.status === "VERIFIED_WITH_WARNING";
  // runs saved before odd/even was a market are counted again from their expected goals
  const odd =
    m?.["total_odd"] ?? (m ? oddEven(r.input.lambdaHome, r.input.lambdaAway, r.seed).odd : null);
  return (
    <>
      <Stats
        items={[
          [
            "Verification",
            <span className={`text-xl ${verified ? "text-primary" : "text-destructive"}`}>
              {r.status.replaceAll("_", " ")}
            </span>,
          ],
          ["Simulations", r.runs.toLocaleString()],
          ["Converged", r.converged ? "Yes" : "No"],
          ["Run time", `${r.durationMs} ms`],
        ]}
      />
      <p className="text-sm text-muted-foreground">
        Verified means the calculations agree with each other, not that the model predicts well: in
        backtests it has not beaten a plain league average. Expected goals{" "}
        {r.input.lambdaHome.toFixed(2)} v {r.input.lambdaAway.toFixed(2)}, seed {r.seed}.
      </p>
      {r.reasons.length > 0 && (
        <ul className="list-disc pl-5 text-sm">
          {r.reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}

      <Card title="How the prediction was built">
        <Table
          head={[
            "Outcome",
            "Initial (Day 3 model)",
            "Monte Carlo",
            "Analytic check",
            "Final verified",
          ]}
          rows={OUTCOMES.map(([k, label]) => [
            label,
            pct(r.initial[k]),
            pct(m?.[k]),
            pct(r.analytic?.[k]),
            r.final ? pct(r.final[k]) : "Withheld",
          ])}
        />
      </Card>

      {m && (
        <>
          {odd != null && (
            <Card title="Total goals: odd or even">
              <Stats
                items={[
                  ["Simulated pick", odd > 0.5 ? "Odd" : "Even"],
                  ["Odd", pct(odd)],
                  ["Even", pct(1 - odd)],
                ]}
              />
              <p className="text-sm text-muted-foreground">
                This is close to a coin flip, so expect the pick to miss about half the time.
              </p>
            </Card>
          )}
          <Grid>
            <Card title="95% simulation intervals">
              {["home", "draw", "away", "over_2_5", "btts_yes"].map((k) => {
                const [lo, hi] = r.intervals[k] ?? [0, 0];
                return (
                  <div key={k} className="mb-3 text-sm">
                    <div className="flex justify-between">
                      <span className="capitalize">{name(k)}</span>
                      <span className="tabular-nums">
                        {pct(m[k])} ({pct(lo)} to {pct(hi)})
                      </span>
                    </div>
                    <div className="relative h-3 rounded bg-muted">
                      <div
                        className="absolute h-3 rounded bg-primary"
                        style={{
                          left: `${lo * 100}%`,
                          width: `${Math.max(0.4, (hi - lo) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
              <p className="text-xs text-muted-foreground">
                These measure sampling noise only, not how uncertain the football is.
              </p>
            </Card>
            <Card title="Scoreline probabilities">
              <table
                className="w-full table-fixed text-center text-xs tabular-nums"
                aria-label="Scoreline heatmap"
              >
                <thead>
                  <tr>
                    <th>H \ A</th>
                    {r.heatmap[0]?.map((_, a) => (
                      <th key={a}>{a}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {r.heatmap.map((row, h) => (
                    <tr key={h}>
                      <th>{h}</th>
                      {row.map((p, a) => (
                        <td
                          key={a}
                          className="py-2"
                          title={`${h}-${a}: ${pct(p)}`}
                          style={{
                            background: `color-mix(in oklab, var(--primary) ${Math.round((55 * p) / Math.max(...r.heatmap.flat()))}%, transparent)`,
                          }}
                        >
                          {(p * 100).toFixed(1)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted-foreground">
                Percent of simulations. Scores above 6 goals a side are simulated but not drawn
                here.
              </p>
            </Card>
            <Card title="Convergence">
              <Chart>
                <LineChart data={r.history}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="n" fontSize={11} />
                  <YAxis fontSize={11} tickFormatter={(v: number) => `${Math.round(v * 100)}%`} />
                  <Tooltip formatter={(v) => pct(Number(v))} />
                  <Legend />
                  <Line
                    dataKey="home"
                    name="Home"
                    stroke="var(--primary)"
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    dataKey="draw"
                    name="Draw"
                    stroke="var(--muted-foreground)"
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    dataKey="away"
                    name="Away"
                    stroke="var(--destructive)"
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </Chart>
              <p className="text-xs text-muted-foreground">
                Running estimate after each batch of simulations.
              </p>
            </Card>
            {r.goalDistribution && (
              <Card title="Goals per team">
                <Chart>
                  <BarChart
                    data={r.goalDistribution.home.map((h, i) => ({
                      goals: h.goals,
                      Home: h.simulated,
                      Away: r.goalDistribution!.away[i]!.simulated,
                    }))}
                  >
                    <XAxis dataKey="goals" fontSize={11} />
                    <YAxis fontSize={11} tickFormatter={(v: number) => `${Math.round(v * 100)}%`} />
                    <Tooltip formatter={(v) => pct(Number(v))} />
                    <Legend />
                    <Column dataKey="Home" fill="var(--primary)" isAnimationActive={false} />
                    <Column
                      dataKey="Away"
                      fill="var(--muted-foreground)"
                      isAnimationActive={false}
                    />
                  </BarChart>
                </Chart>
              </Card>
            )}
          </Grid>

          <Grid>
            <Card title="All markets">
              <div className="max-h-80 overflow-y-auto">
                <Table
                  head={["Market", "Probability"]}
                  rows={Object.entries(m).map(([k, v]) => [
                    name(k),
                    k.startsWith("expected") ? v.toFixed(2) : pct(v),
                  ])}
                />
              </div>
              {r.advanceHome != null && (
                <p className="text-sm">
                  Home side goes through (extra time and penalties): {pct(r.advanceHome)}
                </p>
              )}
            </Card>
            <Card title="Asian handicap, home side">
              <Table
                head={["Line", "Win", "Push", "Lose"]}
                rows={r.handicaps.map((h) => [
                  h.line > 0 ? `+${h.line}` : h.line,
                  pct(h.win),
                  pct(h.push),
                  pct(h.loss),
                ])}
              />
            </Card>
          </Grid>
          <Card title="First half">
            {r.firstHalf ? (
              <>
                <Table
                  head={["Market", "Probability"]}
                  rows={Object.entries(r.firstHalf).map(([k, v]) => [
                    name(k),
                    k.startsWith("expected") ? v.toFixed(2) : pct(v),
                  ])}
                />
                <p className="text-xs text-muted-foreground">
                  Assumes each goal falls before half time at the share seen in stored match events.
                </p>
              </>
            ) : (
              <p className="text-sm">Not modelled for this run.</p>
            )}
          </Card>
          <Card title="Scenarios (hypothetical, not expected conditions)">
            <Table
              head={[
                "Scenario",
                "Assumption",
                "Home",
                "Draw",
                "Away",
                "Over 2.5",
                "Home change (points)",
              ]}
              rows={r.scenarios.map((s) => [
                s.name,
                s.assumption,
                pct(s.outcomes["home"]),
                pct(s.outcomes["draw"]),
                pct(s.outcomes["away"]),
                pct(s.outcomes["over_2_5"]),
                signed(s.impact["home"] ?? 0),
              ])}
            />
          </Card>
        </>
      )}

      <Card title="Agents">
        <Table
          head={["Agent", "Status", "Attempts", "Time", "Confidence", "Note"]}
          rows={r.executions.map((e) => [
            e.agentId,
            e.status,
            e.attempts,
            `${e.durationMs} ms`,
            e.confidence == null ? "–" : pct(e.confidence),
            e.error ?? "",
          ])}
        />
      </Card>
      <Grid>
        <Card title="Agreement between estimates">
          <Table
            head={["Outcome", "Largest gap (points)"]}
            rows={r.disagreement.map((d) => [
              d.market,
              d.spread == null ? "–" : (d.spread * 100).toFixed(2),
            ])}
          />
          <p className="text-xs text-muted-foreground">
            Compares Monte Carlo, analytic and stored Day 3 figures.
          </p>
        </Card>
        <Card title="Anomalies">
          <Table
            head={["Severity", "Finding"]}
            empty="Nothing unusual found."
            rows={r.anomalies.map((a) => [a.severity, a.message])}
          />
        </Card>
      </Grid>
      <Card
        title={`Verification report: ${r.checks.filter((c) => c.status === "pass").length} of ${r.checks.length} checks passed`}
      >
        <div className="max-h-80 overflow-y-auto">
          <Table
            head={["Check", "Result", "Observed", "Expected", "Detail"]}
            rows={[...r.checks]
              .sort((a, b) => Number(a.status === "pass") - Number(b.status === "pass"))
              .map((c) => [
                c.name,
                <b className={c.status === "pass" ? "text-primary" : "text-destructive"}>
                  {c.status}
                </b>,
                +c.observed.toFixed(5),
                +c.expected.toFixed(5),
                c.detail,
              ])}
          />
        </div>
      </Card>
    </>
  );
}
