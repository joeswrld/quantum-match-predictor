import { createClient } from "npm:@supabase/supabase-js@2";
const env = (k: string) => Deno.env.get(k) ?? "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const ok = <T>(r: { data: T; error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

Deno.serve(async (req) => {
  const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
  if ((await db.rpc("verify_ingest_secret", { token })).data !== true)
    return new Response("Unauthorized", { status: 401 });
  const until = new Date(Date.now() + 14 * 864e5).toISOString();
  const fixtures = ok(await db.from("fixtures").select("id,external_id,home_team_id,away_team_id")
    .eq("data_source", "sportmonks").gt("kickoff_at", new Date().toISOString()).lt("kickoff_at", until)
    .order("kickoff_at").limit(50)) as any[];
  const out = { fixtures: fixtures.length, records: 0, errors: [] as string[] };
  for (const f of fixtures) {
    try {
      const res = await fetch(
        `https://api.sportmonks.com/v3/football/fixtures/${f.external_id.replace("sm-", "")}?include=participants;sidelined.player;sidelined.type`,
        { headers: { Authorization: env("SPORTMONKS_API_TOKEN") } },
      );
      const body = await res.json();
      if (!res.ok || !body.data) throw new Error(`${res.status} ${body.message ?? "no data"}`);
      for (const s of body.data.sidelined ?? []) {
        if (!s.player) continue;
        const side = body.data.participants?.find((p: any) => p.id === s.participant_id)?.meta?.location;
        const team = side === "home" ? f.home_team_id : side === "away" ? f.away_team_id : null;
        const player = ok(await db.from("players").upsert({
          external_id: `sm-${s.player_id}`, name: s.player.display_name ?? s.player.name,
          current_team_id: team, data_source: "sportmonks",
        }, { onConflict: "external_id" }).select("id").single()) as { id: string };
        ok(await db.from("player_availability").upsert({
          fixture_id: f.id, player_id: player.id, team_id: team,
          type: s.type?.developer_name ?? String(s.type_id), reason: s.type?.name ?? null,
          updated_at: new Date().toISOString(),
        }, { onConflict: "fixture_id,player_id" }));
        out.records++;
      }
    } catch (e) {
      out.errors.push(`${f.external_id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return Response.json(out);
});
