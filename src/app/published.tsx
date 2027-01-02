import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useRecords } from "./data";
import { pct } from "./math";
import { Card, Stats } from "./ui";

const db = supabase as unknown as SupabaseClient;

type Row = {
  btts_yes_probability: number | null;
  over_probability: number;
  under_probability: number;
  odd_probability: number;
  even_probability: number;
  expected_total: number;
  verification_status: string;
};

export function Published({ fixtureId }: { fixtureId: string }) {
  const { data } = useRecords<Row>(["published", fixtureId], () =>
    db
      .from("odd_even_predictions")
      .select("*")
      .eq("fixture_id", fixtureId)
      .order("created_at", { ascending: false })
      .limit(1),
  );
  const p = data?.[0];
  if (!p) return null;
  return (
    <Card title="Published prediction">
      <Stats
        items={[
          ["Over 1.5", pct(p.over_probability)],
          ["Under 1.5", pct(p.under_probability)],
          ["BTTS Yes", p.btts_yes_probability == null ? "–" : pct(p.btts_yes_probability)],
          ["BTTS No", p.btts_yes_probability == null ? "–" : pct(1 - p.btts_yes_probability)],
          ["Odd goals", pct(p.odd_probability)],
          ["Even goals", pct(p.even_probability)],
          ["Expected goals", Number(p.expected_total).toFixed(2)],
          ["Verification", p.verification_status],
        ]}
      />
    </Card>
  );
}
