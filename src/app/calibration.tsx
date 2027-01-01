import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useRecords } from "./data";
import { pct } from "./math";
import { Card, Table } from "./ui";

type Row = {
  market: string;
  model_version: string;
  is_backtest: boolean;
  matches: number;
  accuracy: number;
  mean_probability: number;
  actual_rate: number;
  brier: number;
  log_loss: number;
};
const db = supabase as unknown as SupabaseClient;

export function Calibration() {
  const { data } = useRecords<Row>(["calibration"], () => db.from("model_calibration").select("*"));
  return (
    <Card title="Accuracy, log loss and calibration">
      <div className="overflow-x-auto">
        <Table
          head={[
            "Market",
            "Model",
            "Sample",
            "Matches",
            "Accuracy",
            "Predicted",
            "Actual",
            "Brier",
            "Log loss",
          ]}
          rows={(data ?? []).map((r) => [
            r.market,
            r.model_version,
            r.is_backtest ? "Backtest" : "Live",
            r.matches,
            pct(r.accuracy),
            pct(r.mean_probability),
            pct(r.actual_rate),
            Number(r.brier).toFixed(3),
            Number(r.log_loss).toFixed(3),
          ])}
          empty="No finished matches to score yet."
        />
      </div>
    </Card>
  );
}
