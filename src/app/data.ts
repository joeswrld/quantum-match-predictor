import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type Team = Tables<"teams">;
export type Player = Tables<"players">;
export type Stat = Tables<"statistics">;
type Fx = Tables<"fixtures">;
export type Match = Fx & {
  home?: Team | undefined;
  away?: Team | undefined;
  result?: Tables<"match_results"> | undefined;
  prediction?: Tables<"predictions"> | undefined;
};

const names = [
  "teams",
  "players",
  "fixtures",
  "match_results",
  "predictions",
  "statistics",
  "simulations",
  "verification_records",
  "quantum_experiments",
  "model_performance",
] as const;
type Raw = { [K in (typeof names)[number]]: Tables<K>[] };

/** Sample rows, used only when VITE_DEMO_DATA is "true" and no fixtures are stored. */
function demo(): Raw {
  const base = { is_demo: true, data_source: "demo" };
  const teams = ["Harbour", "Savanna", "Plateau", "Delta", "Coast", "Summit"].map((n, i) => ({
    ...base,
    id: `t${i}`,
    name: `Demo ${n} FC`,
    short_name: n,
    country: "Demo",
    competition: i < 4 ? "Demo League" : "Demo Cup",
  }));
  const players = teams.flatMap((t, i) =>
    ["Forward", "Midfielder"].map((p, j) => ({
      ...base,
      id: `p${i}${j}`,
      name: `Demo ${p} ${i + 1}`,
      position: p,
      current_team_id: t.id,
      jersey_number: 9 - j,
    })),
  );
  const fixtures: unknown[] = [],
    match_results: unknown[] = [],
    predictions: unknown[] = [];
  [-3, -2, -1, -1, -1, 0, 0, 0, 1, 1, 1, 3].forEach((d, i) => {
    const at = new Date();
    at.setDate(at.getDate() + d);
    at.setHours(13 + (i % 3) * 2, 0, 0, 0);
    const h = i % 6,
      a = (i + 1 + (i % 3)) % 6,
      id = `f${i}`;
    fixtures.push({
      ...base,
      id,
      kickoff_at: at.toISOString(),
      competition: teams[h]!.competition,
      status: d < 0 ? "finished" : "scheduled",
      venue: "Demo Ground",
      home_team_id: `t${h}`,
      away_team_id: `t${a}`,
    });
    const ph = 0.3 + (i % 4) * 0.08,
      pd = 0.27;
    predictions.push({
      ...base,
      id: `pr${i}`,
      fixture_id: id,
      prediction_version_id: "demo",
      generated_at: new Date(at.getTime() - 864e5).toISOString(),
      probability_home: ph,
      probability_draw: pd,
      probability_away: 1 - ph - pd,
      predicted_home_goals: 1 + (i % 4) * 0.3,
      predicted_away_goals: 0.7 + (i % 3) * 0.35,
    });
    if (d < 0)
      match_results.push({
        ...base,
        id: `r${i}`,
        fixture_id: id,
        home_score: (i * 2) % 4,
        away_score: i % 3,
      });
  });
  const statistics = [
    ...teams.map((t, i) => ({ t: t.id, p: null, k: "possession", v: 44 + i * 3 })),
    ...teams.map((t, i) => ({ t: t.id, p: null, k: "shots_on_target", v: 3 + (i % 4) })),
    ...players.map((p, i) => ({ t: p.current_team_id, p: p.id, k: "goals", v: i % 5 })),
    ...players.map((p, i) => ({ t: p.current_team_id, p: p.id, k: "minutes", v: 450 + i * 30 })),
  ].map((s, i) => ({
    ...base,
    id: `s${i}`,
    team_id: s.t,
    player_id: s.p,
    fixture_id: null,
    statistic_key: s.k,
    value: s.v,
  }));
  return {
    teams,
    players,
    fixtures,
    match_results,
    predictions,
    statistics,
    simulations: [],
    verification_records: [],
    quantum_experiments: [],
    model_performance: [],
  } as unknown as Raw;
}

/** Reads every page of a query, since the API returns at most 1000 rows at a time. */
async function all(table: (typeof names)[number]) {
  const rows: unknown[] = [];
  for (let from = 0; from < (table === "teams" ? 60000 : 20000); from += 1000) {
    let q = supabase.from(table).select("*").order("id");
    if (table === "fixtures") {
      const day = 864e5;
      q = q
        .gte("kickoff_at", new Date(Date.now() - 200 * day).toISOString())
        .lte("kickoff_at", new Date(Date.now() + 90 * day).toISOString())
        // the worldwide feed is large, so only a few days of it are loaded
        .or(
          `data_source.eq.bigballsdata,and(kickoff_at.gte.${new Date(Date.now() - 3 * day).toISOString()},kickoff_at.lte.${new Date(Date.now() + 3 * day).toISOString()})`,
        );
    }
    const { data, error } = await q.range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}

async function load() {
  const paged = new Set<string>(["teams", "players", "fixtures", "match_results"]);
  const res = await Promise.all(
    names.map(async (n) => {
      if (paged.has(n)) return all(n);
      const { data, error } = await supabase
        .from(n)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw new Error(error.message);
      return data;
    }),
  );
  let raw = Object.fromEntries(names.map((n, i) => [n, res[i]])) as unknown as Raw;
  const isDemo = import.meta.env["VITE_DEMO_DATA"] === "true" && raw.fixtures.length === 0;
  if (isDemo) raw = demo();
  const teams = new Map(raw.teams.map((t) => [t.id, t]));
  const results = new Map(raw.match_results.map((r) => [r.fixture_id, r]));
  const matches: Match[] = raw.fixtures
    .map((f) => ({
      ...f,
      home: teams.get(f.home_team_id),
      away: teams.get(f.away_team_id),
      result: results.get(f.id),
      // latest prediction issued before kickoff, so later runs never count towards accuracy
      prediction: raw.predictions
        .filter((p) => p.fixture_id === f.id && p.generated_at < f.kickoff_at)
        .sort((a, b) => b.generated_at.localeCompare(a.generated_at))[0],
    }))
    .sort((a, b) => a.kickoff_at.localeCompare(b.kickoff_at));
  const updatedAt = raw.fixtures
    .map((f) => f.updated_at)
    .sort()
    .at(-1);
  return { ...raw, matches, isDemo, updatedAt };
}
export type Data = Awaited<ReturnType<typeof load>>;
export const useData = () => useQuery({ queryKey: ["football"], queryFn: load, staleTime: 60_000 });
/** Records for one match, team or player, read on demand so large tables are never cut off. */
export const useRecords = <T>(
  key: string[],
  read: () => PromiseLike<{ data: unknown; error: { message: string } | null }>,
) =>
  useQuery({
    queryKey: ["records", ...key],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await read();
      if (error) throw new Error(error.message);
      return (data ?? []) as T[];
    },
  });
const HOME: Record<string, string> = {
  EPL: "England",
  "La Liga": "Spain",
  "Serie A": "Italy",
  Bundesliga: "Germany",
  "Ligue 1": "France",
  MLS: "USA",
  "UEFA Champions League": "Europe",
};
/** Worldwide competitions are stored as "Country · League". */
export const countryOf = (competition: string | null) => {
  const [first = "", ...rest] = (competition ?? "").split(" · ");
  return rest.length ? first : (HOME[first] ?? "Other");
};
type Score = { home_score: number; away_score: number };
export type Live = {
  id: string;
  status: string;
  live_home_score: number | null;
  live_away_score: number | null;
  match_results: Score | Score[] | null;
};

/** Scores for matches that kicked off in the last few hours, re-read every 30 seconds. */
export const useLive = () =>
  useQuery({
    queryKey: ["live"],
    refetchInterval: 30_000,
    queryFn: async () => {
      // the live score columns are newer than the generated database types
      const { data, error } = await (supabase as unknown as SupabaseClient)
        .from("fixtures")
        .select("id,status,live_home_score,live_away_score,match_results(home_score,away_score)")
        .gte("kickoff_at", new Date(Date.now() - 4 * 36e5).toISOString())
        .lte("kickoff_at", new Date(Date.now() + 10 * 60e3).toISOString());
      if (error) throw new Error(error.message);
      return new Map((data as unknown as Live[]).map((f) => [f.id, f]));
    },
  });

/** What a match card should show: the final score if there is one, else the running score. */
export function scoreOf(m: Match, live?: Live) {
  const final = [live?.match_results ?? m.result].flat()[0];
  const playing = (live?.status ?? m.status) === "live" && !final;
  return {
    playing,
    home: final?.home_score ?? (playing ? live?.live_home_score : undefined),
    away: final?.away_score ?? (playing ? live?.live_away_score : undefined),
  };
}