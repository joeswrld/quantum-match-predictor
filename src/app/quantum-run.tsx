import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useRecords } from "./data";
import { Card } from "./ui";

// a trailing slash would request //run, which the service does not have
const API = (import.meta.env["VITE_QUANTUM_API_URL"] as string | undefined)?.replace(/\/+$/, "");
type Fixture = { id: string; home: { name: string }; away: { name: string } };

export function QuantumRun() {
  const client = useQueryClient();
  const [id, setId] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { data } = useRecords<Fixture>(["quantum-fixtures"], () =>
    supabase
      .from("fixtures")
      .select(
        "id,home:teams!home_team_id(name),away:teams!away_team_id(name),match_predictions!inner(id)",
      )
      .gt("kickoff_at", new Date().toISOString())
      .eq("match_predictions.is_backtest", false)
      .order("kickoff_at")
      .limit(30),
  );
  if (!API) return null;

  async function run() {
    setBusy(true);
    setNote("Running. The first run can take about a minute while the server wakes.");
    try {
      const res = await fetch(`${API}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fixture_id: id }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.detail ?? res.statusText);
      setNote(body.reused ? "This match already has results below." : "Saved. Results are below.");
      await client.invalidateQueries();
    } catch (e) {
      setNote(`The run failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Run an experiment">
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Match"
          className="max-w-full rounded border bg-background p-2 text-sm"
          value={id}
          onChange={(e) => setId(e.target.value)}
        >
          <option value="">Choose an upcoming match</option>
          {data?.map((f) => (
            <option key={f.id} value={f.id}>
              {f.home.name} v {f.away.name}
            </option>
          ))}
        </select>
        <button
          className="rounded bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
          disabled={!id || busy}
          onClick={run}
        >
          {busy ? "Running…" : "Run on simulator"}
        </button>
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {note}
      </p>
    </Card>
  );
}
