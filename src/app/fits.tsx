import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useRecords } from "./data";
import { Card, Table } from "./ui";

type Fit = {
  name: string;
  test_n: number;
  fitted_loss: number;
  current_loss: number;
  improves: boolean;
};
const db = supabase as unknown as SupabaseClient;

export function Fits() {
  const { data } = useRecords<Fit>(["fits"], () =>
    db.from("mathematical_fits").select("*").order("created_at", { ascending: false }).limit(4),
  );
  return (
    <Card title="Model fitting experiments">
      <p className="text-sm text-muted-foreground">
        Fitted on older matches and scored on later ones. Lower loss is better. These do not change
        published predictions.
      </p>
      <div className="overflow-x-auto">
        <Table
          head={["Fit", "Test matches", "Fitted loss", "Current loss", "Better"]}
          rows={(data ?? []).map((f) => [
            f.name.replaceAll("_", " "),
            f.test_n,
            f.fitted_loss.toFixed(4),
            f.current_loss.toFixed(4),
            f.improves ? "Yes" : "No",
          ])}
          empty="No fits recorded yet."
        />
      </div>
    </Card>
  );
}

type Report = {
  engine_version: string;
  gate: string;
  created_at: string;
  outputs: { simulation?: { runs: number } };
};

export function MathReport({ fixtureId }: { fixtureId: string }) {
  const { data } = useRecords<Report>(["math-report", fixtureId], () =>
    db
      .from("mathematical_verification_reports")
      .select("*")
      .eq("fixture_id", fixtureId)
      .order("created_at", { ascending: false })
      .limit(1),
  );
  const r = data?.[0];
  if (!r) return null;
  return (
    <Card title="Mathematical verification report">
      <p className="text-sm">
        {r.gate} · {r.engine_version} · {r.outputs.simulation?.runs.toLocaleString()} simulations ·{" "}
        {new Date(r.created_at).toLocaleString()}
      </p>
      <p className="text-sm text-muted-foreground">
        This checks the calculations. It does not guarantee the match result.
      </p>
    </Card>
  );
}
