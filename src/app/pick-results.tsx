import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useRecords } from "./data";
import { Card, Table } from "./ui";

export type PickResult = {
  fixture_id: string;
  match: string;
  kickoff_at: string;
  market: string;
  home_score: number;
  away_score: number;
  won: boolean;
};
const db = supabase as unknown as SupabaseClient;

export function usePickResults() {
  const { data } = useRecords<PickResult>(["pick-results"], () =>
    db.from("pick_results").select("*").order("kickoff_at", { ascending: false }).limit(1000),
  );
  return data ?? [];
}

export function TrackRecord() {
  const rows = usePickResults();
  const summary = ["Over 0.5", "Over 1.5"].map((market) => {
    const list = rows.filter((r) => r.market === market);
    const won = list.filter((r) => r.won).length;
    return `${market}: ${won} won, ${list.length - won} lost`;
  });
  return (
    <Card title="Results of strong picks">
      <p className="text-sm font-semibold">{summary.join(" · ")}</p>
      <div className="overflow-x-auto">
        <Table
          head={["Match", "Date", "Pick", "Score", "Result"]}
          rows={rows.map((r) => [
            r.match,
            new Date(r.kickoff_at).toLocaleDateString(),
            r.market,
            `${r.home_score}-${r.away_score}`,
            r.won ? "✅ Won" : "❌ Lost",
          ])}
          empty="No strong pick has finished yet."
        />
      </div>
    </Card>
  );
}
