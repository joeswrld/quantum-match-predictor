/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase rows are untyped here */
// What a match page shows before (or without) the provider's data for that match:
// each side's earlier matches, always labelled as such.
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Match } from "./data";
import { Card, Empty, Table } from "./ui";

const db = supabase as unknown as SupabaseClient;
export const clean = (s: string) =>
  s.replaceAll("&apos;", "’").replaceAll("&#39;", "’").replaceAll("&amp;", "&");

export type Game = {
  id: string;
  kickoff_at: string;
  home_team_id: string;
  match_results: Score | Score[] | null;
};
type Score = { home_score: number; away_score: number };
export type Side = {
  team: string;
  games: Game[];
  stats: { fixture_id: string; statistic_key: string; value: number }[];
  goals: {
    fixture_id: string;
    minute: number | null;
    detail: string | null;
    players: { name: string } | null;
  }[];
  lineups: { fixture_id: string; starters: { name: string }[] | null }[];
};

async function side(team: string, before: string): Promise<Side> {
  const ok = ({ data, error }: { data: unknown; error: { message: string } | null }) => {
    if (error) throw new Error(error.message);
    return data as any;
  };
  const games: Game[] = ok(
    await db
      .from("fixtures")
      .select("id,kickoff_at,home_team_id,match_results(home_score,away_score)")
      .or(`home_team_id.eq.${team},away_team_id.eq.${team}`)
      .eq("status", "finished")
      .lt("kickoff_at", before)
      .order("kickoff_at", { ascending: false })
      .limit(10),
  );
  const ids = games.map((g) => g.id);
  if (!ids.length) return { team, games, stats: [], goals: [], lineups: [] };
  const [stats, goals, lineups] = await Promise.all([
    db
      .from("statistics")
      .select("fixture_id,statistic_key,value")
      .eq("team_id", team)
      .is("player_id", null)
      .in("fixture_id", ids),
    db
      .from("match_events")
      .select("fixture_id,minute,detail,players(name)")
      .eq("team_id", team)
      .eq("type", "Goal")
      .in("fixture_id", ids),
    db.from("lineups").select("fixture_id,starters").eq("team_id", team).in("fixture_id", ids),
  ]);
  return { team, games, stats: ok(stats), goals: ok(goals), lineups: ok(lineups) };
}

export function useRecent(m: Match) {
  return useQuery({
    queryKey: ["recent", m.id],
    staleTime: 60_000,
    queryFn: () =>
      Promise.all([side(m.home_team_id, m.kickoff_at), side(m.away_team_id, m.kickoff_at)]),
  });
}

export function form(s: Side) {
  const scores = s.games.flatMap((g) => {
    const r = [g.match_results].flat()[0];
    if (!r) return [];
    const home = g.home_team_id === s.team;
    return [{ f: home ? r.home_score : r.away_score, a: home ? r.away_score : r.home_score }];
  });
  const per = (x: number) => (scores.length ? (x / scores.length).toFixed(2) : "–");
  return {
    "Matches counted": scores.length,
    "Won, drawn, lost": [
      scores.filter((x) => x.f > x.a),
      scores.filter((x) => x.f === x.a),
      scores.filter((x) => x.f < x.a),
    ]
      .map((x) => x.length)
      .join(" / "),
    "Goals scored per match": per(scores.reduce((t, x) => t + x.f, 0)),
    "Goals conceded per match": per(scores.reduce((t, x) => t + x.a, 0)),
  };
}

const average = (s: Side, key: string) => {
  const v = s.stats.filter((x) => x.statistic_key === key).map((x) => Number(x.value));
  return v.length ? `${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)} (${v.length})` : "–";
};
const note = "text-sm text-muted-foreground mb-2";
const names = (m: Match) => [m.home?.name ?? "Home", m.away?.name ?? "Away"];

type Props = { m: Match; sides: Side[] };

export function RecentComparison({ m, sides }: Props) {
  const [home, away] = sides as [Side, Side];
  const a = form(home),
    b = form(away);
  const keys = [...new Set(sides.flatMap((s) => s.stats.map((x) => x.statistic_key)))].sort();
  return (
    <>
      <p className={note}>
        No statistics for this match yet. Averages from each side’s last 10 earlier matches;
        brackets show how many had the statistic.
      </p>
      <Table
        head={["Statistic", ...names(m)]}
        rows={[
          ...Object.keys(a).map((k) => [k, a[k as keyof typeof a], b[k as keyof typeof b]]),
          ...keys.map((k) => [k.replaceAll("_", " "), average(home, k), average(away, k)]),
        ]}
      />
    </>
  );
}

export function RecentGoals({ m, sides }: Props) {
  const rows = sides.flatMap((s, i) =>
    s.games.slice(0, 5).flatMap((g) =>
      s.goals
        .filter((e) => e.fixture_id === g.id)
        .sort((x, y) => (x.minute ?? 0) - (y.minute ?? 0))
        .map((e) => [
          new Date(g.kickoff_at).toLocaleDateString(),
          names(m)[i],
          e.minute ?? "–",
          clean(e.players?.name ?? "–"),
          e.detail ?? "Goal",
        ]),
    ),
  );
  return (
    <>
      <p className={note}>
        No events stored for this match. Below are goals from each side’s last five matches, where
        collected.
      </p>
      <Table
        head={["Date", "Team", "Minute", "Scorer", "Type"]}
        rows={rows}
        empty="No goal events collected for their recent matches."
      />
    </>
  );
}

export function RecentLineups({ m, sides }: Props) {
  const rows = sides.flatMap((s, i) => {
    const game = s.games.find((g) =>
      s.lineups.some((l) => l.fixture_id === g.id && l.starters?.length),
    );
    const lineup = s.lineups.find((l) => l.fixture_id === game?.id);
    return game && lineup
      ? [
          [
            names(m)[i],
            new Date(game.kickoff_at).toLocaleDateString(),
            clean(lineup.starters!.map((p) => p.name).join(", ")),
          ],
        ]
      : [];
  });
  return (
    <>
      <p className={note}>
        No lineup stored for this match. These are each side’s most recent stored starters, not a
        confirmed or predicted team.
      </p>
      <Table
        head={["Team", "From match on", "Starters"]}
        rows={rows}
        empty="No earlier lineups collected for either side."
      />
    </>
  );
}
