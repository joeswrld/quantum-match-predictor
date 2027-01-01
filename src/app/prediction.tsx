import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useRecords } from "./data";
import { pct } from "./math";
import { brierByPeriod, type EvalRow } from "./evaluation";
import { oddEven } from "./odd-even";
import { Bar, Card, Empty, Stats, Table } from "./ui";

// the Day 3 tables are newer than the generated database types
const db = supabase as unknown as SupabaseClient;

type Prediction = {
  model_version: string;
  as_of: string;
  lambda_home: number;
  lambda_away: number;
  p_over15: number;
  p_under15: number;
  scorelines: { home: number; away: number; p: number }[];
  uncertainty: { p_over15_low?: number; p_over15_high?: number } | null;
  factors: string[] | null;
};

const CAVEAT =
  "Experimental: in backtests this model has not beaten a plain league average, so do not treat it as having predictive skill.";

export function ModelPrediction({ fixtureId, kickoff }: { fixtureId: string; kickoff: string }) {
  const { data, error } = useRecords<Prediction>(["model-prediction", fixtureId, kickoff], () =>
    db
      .from("match_predictions")
      .select("*")
      .eq("fixture_id", fixtureId)
      .eq("is_backtest", false)
      .lt("as_of", kickoff)
      .order("calculated_at", { ascending: false })
      .limit(1),
  );
  if (error) return <Empty>Could not load the model prediction: {error.message}</Empty>;
  if (!data) return null;
  const p = data[0];
  if (!p) return <Empty>No model prediction was made for this match before kickoff.</Empty>;
  const { p_over15_low: low, p_over15_high: high } = p.uncertainty ?? {};
  const parity = oddEven(p.lambda_home, p.lambda_away, fixtureId);
  return (
    <>
      <Card title="Total goals: odd or even">
        <Stats
          items={[
            ["Simulated pick", parity.pick],
            ["Odd", pct(parity.odd)],
            ["Even", pct(parity.even)],
            ["Simulations", parity.runs.toLocaleString()],
          ]}
        />
        <p className="text-sm text-muted-foreground">
          Odd and even are close to a coin flip. Expect this pick to be wrong about half the time.
        </p>
      </Card>
      <Card title="Over / Under 1.5 goals model">
        <p className="text-sm text-muted-foreground">{CAVEAT}</p>
        <Stats
          items={[
            ["Over 1.5 goals", pct(p.p_over15)],
            ["Under 1.5 goals", pct(p.p_under15)],
            ["Home expected goals", p.lambda_home.toFixed(2)],
            ["Away expected goals", p.lambda_away.toFixed(2)],
          ]}
        />
        {low != null && high != null && (
          <p className="text-sm">
            Rough range for Over 1.5: {pct(low)} to {pct(high)} (heuristic, not calibrated).
          </p>
        )}
        {(p.scorelines ?? []).slice(0, 5).map((s) => (
          <Bar key={`${s.home}-${s.away}`} label={`${s.home}-${s.away}`} value={s.p} />
        ))}
        <ul className="list-disc pl-5 text-sm">
          {(p.factors ?? []).map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          {p.model_version}, using results known at {new Date(p.as_of).toLocaleString()}.
        </p>
      </Card>
    </>
  );
}

async function readEvaluation() {
  const rows: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("evaluation_rows")
      .select("model_version,is_backtest,kickoff_at,p,p_base,y")
      .order("fixture_id")
      .order("model_version")
      .order("is_backtest")
      .range(from, from + 999);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < 1000) return { data: rows, error: null };
  }
}

export function ModelBacktest() {
  const { data, error } = useRecords<EvalRow>(["model-evaluation"], readEvaluation);
  if (error) return <Empty>Could not load the model backtest: {error.message}</Empty>;
  if (!data) return null;
  return (
    <Card title="Over 1.5 goals model: Brier score (lower is better)">
      <p className="text-sm text-muted-foreground">{CAVEAT}</p>
      <Table
        head={["Model", "Type", "Period", "Matches", "Model score", "League average"]}
        rows={brierByPeriod(data).map((r) => [
          r.model,
          r.type,
          r.period,
          r.n,
          r.brier.toFixed(4),
          r.base.toFixed(4),
        ])}
      />
    </Card>
  );
}
