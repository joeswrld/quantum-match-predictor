import { createClient } from "npm:@supabase/supabase-js@2";
import { num, status, uniq, valid } from "./map.ts";

const env = (k: string) => Deno.env.get(k);
const db = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!);
const SRC = "api-football";
const LIMIT = Number(env("API_FOOTBALL_DAILY_LIMIT") ?? 100);
const day = (offset = 0) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ok = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
  if (error) throw new Error(error.message);
  return data;
};

type Run = { requests: number; rows: number; used: number; skipped: string[] };

async function api(run: Run, path: string): Promise<any[]> {
  for (let attempt = 1; ; attempt++) {
    if (run.used + run.requests >= LIMIT) throw new Error("Daily request budget reached");
    if (run.requests) await wait(6500); // free plan: 10 requests/minute
    run.requests++;
    let retry: string;
    try {
      const res = await fetch(`https://v3.football.api-sports.io${path}`, {
        headers: { "x-apisports-key": env("API_FOOTBALL_KEY")! },
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) {
        const body = await res.json();
        // the provider reports plan and parameter errors with HTTP 200
        const errors = Object.values(body.errors ?? {});
        if (!errors.length) return body.response;
        if (!body.errors.rateLimit)
          throw Object.assign(new Error(errors.join("; ")), { fatal: true });
        retry = "rate limited";
      } else if (res.status === 429 || res.status >= 500) retry = `HTTP ${res.status}`;
      else throw Object.assign(new Error(`HTTP ${res.status}`), { fatal: true });
    } catch (e: any) {
      if (e.fatal) throw e;
      retry = e.message;
    }
    if (attempt === 3) throw new Error(`${path}: ${retry}`);
    await wait(attempt * 5000);
  }
}

/** Upserts in chunks and returns external_id -> internal id when the table has one. */
async function save(
  run: Run,
  table: string,
  rows: any[],
  onConflict: string,
  ignoreDuplicates = false,
) {
  const ids = new Map<string, string>();
  const hasExt = onConflict === "external_id";
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    ok(await db.from(table).upsert(chunk, { onConflict, ignoreDuplicates }));
    if (hasExt) {
      const found = ok(
        await db
          .from(table)
          .select("id,external_id")
          .in(
            "external_id",
            chunk.map((r) => r.external_id),
          ),
      );
      for (const r of found as any[]) ids.set(r.external_id, r.id);
    }
    run.rows += chunk.length;
  }
  return ids;
}

async function fixtures(run: Run, list: any[]) {
  const good = uniq(list.filter(valid), (f) => String(f.fixture.id));
  if (good.length < list.length)
    run.skipped.push(`${list.length - good.length} invalid or duplicate fixtures`);
  if (!good.length)
    return { teamIds: new Map<string, string>(), fixtureIds: new Map<string, string>() };
  const teams = uniq(
    good.flatMap((f) => [f.teams.home, f.teams.away]),
    (t: any) => String(t.id),
  );
  const teamIds = await save(
    run,
    "teams",
    teams.map((t: any) => ({
      external_id: String(t.id),
      name: t.name,
      crest_url: t.logo,
      data_source: SRC,
      is_demo: false,
    })),
    "external_id",
  );
  const comps = await save(
    run,
    "competitions",
    uniq(
      good.map((f) => ({
        external_id: String(f.league.id),
        name: f.league.name,
        country: f.league.country,
        logo_url: f.league.logo,
        data_source: SRC,
      })),
      (c) => c.external_id,
    ),
    "external_id",
  );
  const fixtureIds = await save(
    run,
    "fixtures",
    good.map((f) => ({
      external_id: String(f.fixture.id),
      competition: f.league.name,
      competition_id: comps.get(String(f.league.id)),
      season: String(f.league.season),
      kickoff_at: f.fixture.date,
      status: status(f.fixture.status.short),
      venue: f.fixture.venue?.name ?? null,
      home_team_id: teamIds.get(String(f.teams.home.id)),
      away_team_id: teamIds.get(String(f.teams.away.id)),
      data_source: SRC,
      is_demo: false,
    })),
    "external_id",
  );
  const results = good
    .filter(
      (f) =>
        status(f.fixture.status.short) === "finished" &&
        f.goals.home !== null &&
        f.goals.away !== null,
    )
    .map((f) => ({
      fixture_id: fixtureIds.get(String(f.fixture.id)),
      home_score: f.goals.home,
      away_score: f.goals.away,
      halftime_home_score: f.score?.halftime?.home ?? null,
      halftime_away_score: f.score?.halftime?.away ?? null,
      data_source: SRC,
      is_demo: false,
    }));
  await save(run, "match_results", results, "fixture_id");
  return { teamIds, fixtureIds };
}

/** One request returns events, lineups, team and player statistics for up to 20 fixtures. */
async function details(run: Run) {
  const due = ok(
    await db
      .from("fixtures")
      .select("external_id")
      .eq("data_source", SRC)
      .gte("kickoff_at", new Date(Date.now() - 3 * 864e5).toISOString())
      .lte("kickoff_at", new Date(Date.now() + 36e5).toISOString())
      .order("details_fetched_at", { nullsFirst: true })
      .limit(20),
  ) as any[];
  if (!due.length) return;
  const list = await api(run, `/fixtures?ids=${due.map((f) => f.external_id).join("-")}`);
  const { teamIds, fixtureIds } = await fixtures(run, list);
  for (const f of list.filter(valid)) {
    const fixture_id = fixtureIds.get(String(f.fixture.id))!;
    const tid = (id: number) => teamIds.get(String(id)) ?? null;
    const people: any[] = [
      ...(f.players ?? []).flatMap((t: any) =>
        t.players.map((p: any) => ({ ...p.player, team: t.team.id })),
      ),
      ...(f.events ?? [])
        .filter((e: any) => e.player?.id)
        .map((e: any) => ({ ...e.player, team: e.team.id })),
    ].filter((p) => p.id && p.name);
    // current team is only set from recent matches, so old data cannot move a player
    const recent = Date.now() - Date.parse(f.fixture.date) < 14 * 864e5;
    const playerIds = await save(
      run,
      "players",
      uniq(people, (p) => String(p.id)).map((p) => ({
        external_id: String(p.id),
        name: p.name,
        data_source: SRC,
        is_demo: false,
        ...(recent ? { current_team_id: tid(p.team) } : {}),
      })),
      "external_id",
    );
    const stat = (team: number, player: number | null, key: string, value: unknown) => ({
      fixture_id,
      team_id: tid(team),
      player_id: player ? playerIds.get(String(player)) : null,
      statistic_key: key.toLowerCase().replace(/%/g, "").trim().replace(/\W+/g, "_"),
      value: num(value),
      period: "full_time",
      data_source: SRC,
      is_demo: false,
      observed_at: new Date().toISOString(),
    });
    const stats = [
      ...(f.statistics ?? []).flatMap((t: any) =>
        t.statistics.map((s: any) =>
          stat(
            t.team.id,
            null,
            s.type === "Ball Possession"
              ? "possession"
              : s.type === "Shots on Goal"
                ? "shots_on_target"
                : s.type,
            s.value,
          ),
        ),
      ),
      ...(f.players ?? []).flatMap((t: any) =>
        t.players.flatMap((p: any) => {
          const s = p.statistics?.[0];
          return !s || !p.player.id
            ? []
            : [
                ["minutes", s.games?.minutes],
                ["goals", s.goals?.total],
                ["assists", s.goals?.assists],
                ["shots", s.shots?.total],
                ["rating", s.games?.rating],
              ].map(([k, v]) => stat(t.team.id, p.player.id, k as string, v));
        }),
      ),
    ].filter((s) => s.value !== null);
    await save(
      run,
      "statistics",
      uniq(stats, (s) => `${s.team_id}${s.player_id}${s.statistic_key}`),
      "fixture_id,team_id,player_id,statistic_key,period",
    );
    await save(
      run,
      "lineups",
      (f.lineups ?? [])
        .filter((l: any) => tid(l.team.id))
        .map((l: any) => ({
          fixture_id,
          team_id: tid(l.team.id),
          formation: l.formation,
          coach: l.coach?.name,
          starters: l.startXI,
          substitutes: l.substitutes,
          updated_at: new Date().toISOString(),
        })),
      "fixture_id,team_id",
    );
    if (f.events?.length) {
      ok(await db.from("match_events").delete().eq("fixture_id", fixture_id));
      ok(
        await db.from("match_events").insert(
          f.events.map((e: any) => ({
            fixture_id,
            team_id: tid(e.team.id),
            player_id: playerIds.get(String(e.player?.id)) ?? null,
            minute: e.time.elapsed,
            extra: e.time.extra,
            type: e.type,
            detail: e.detail,
          })),
        ),
      );
    }
    ok(
      await db
        .from("fixtures")
        .update({ details_fetched_at: new Date().toISOString() })
        .eq("id", fixture_id),
    );
  }
}

async function daily(run: Run) {
  const leagues = await api(run, "/leagues");
  const comps = await save(
    run,
    "competitions",
    leagues.map((l) => ({
      external_id: String(l.league.id),
      name: l.league.name,
      type: l.league.type,
      country: l.country.name,
      logo_url: l.league.logo,
      data_source: SRC,
      updated_at: new Date().toISOString(),
    })),
    "external_id",
  );
  await save(
    run,
    "seasons",
    leagues.flatMap((l) =>
      l.seasons.map((s: any) => ({
        competition_id: comps.get(String(l.league.id)),
        year: s.year,
        start_date: s.start,
        end_date: s.end,
        is_current: s.current,
        coverage: s.coverage,
      })),
    ),
    "competition_id,year",
  );

  const all: any[] = [];
  for (const d of [-1, 0, 1]) all.push(...(await api(run, `/fixtures?date=${day(d)}`)));
  const { teamIds, fixtureIds } = await fixtures(run, all);

  const injuries = (await api(run, `/injuries?date=${day()}`)).filter(
    (i) => i.player?.id && fixtureIds.has(String(i.fixture.id)),
  );
  const playerIds = await save(
    run,
    "players",
    uniq(injuries, (i) => String(i.player.id)).map((i) => ({
      external_id: String(i.player.id),
      name: i.player.name,
      current_team_id: teamIds.get(String(i.team.id)),
      data_source: SRC,
      is_demo: false,
    })),
    "external_id",
  );
  await save(
    run,
    "player_availability",
    uniq(
      injuries.map((i) => ({
        fixture_id: fixtureIds.get(String(i.fixture.id)),
        player_id: playerIds.get(String(i.player.id)),
        team_id: teamIds.get(String(i.team.id)),
        type: i.player.type,
        reason: i.player.reason,
        updated_at: new Date().toISOString(),
      })),
      (r) => `${r.fixture_id}${r.player_id}`,
    ),
    "fixture_id,player_id",
  );

  // first page of odds only, to protect the request budget
  const odds = (await api(run, `/odds?date=${day()}`)).filter((o) =>
    fixtureIds.has(String(o.fixture.id)),
  );
  await save(
    run,
    "bookmaker_odds",
    uniq(
      odds
        .flatMap((o) =>
          o.bookmakers.flatMap((b: any) =>
            b.bets
              .filter((m: any) => m.name === "Match Winner")
              .flatMap((m: any) =>
                m.values.map((v: any) => ({
                  fixture_id: fixtureIds.get(String(o.fixture.id)),
                  bookmaker: b.name,
                  market: m.name,
                  selection: v.value,
                  odd: num(v.odd),
                  updated_at: new Date().toISOString(),
                })),
              ),
          ),
        )
        .filter((r) => r.odd !== null),
      (r) => `${r.fixture_id}${r.bookmaker}${r.selection}`,
    ),
    "fixture_id,bookmaker,market,selection",
  );
}

/** Historical results and future fixtures, one league season per request. */
async function backfill(run: Run) {
  const queue = ok(
    await db
      .from("backfill_queue")
      .select("*")
      .is("done_at", null)
      .lt("attempts", 3)
      .order("attempts")
      .order("season", { ascending: false })
      .limit(3),
  ) as any[];
  for (const q of queue) {
    const where = { league_external_id: q.league_external_id, season: q.season };
    try {
      await fixtures(
        run,
        await api(run, `/fixtures?league=${q.league_external_id}&season=${q.season}`),
      );
      ok(
        await db
          .from("backfill_queue")
          .update({ done_at: new Date().toISOString(), error: null })
          .match(where),
      );
    } catch (e: any) {
      ok(
        await db
          .from("backfill_queue")
          .update({ attempts: q.attempts + 1, error: e.message })
          .match(where),
      );
      run.skipped.push(`${q.league_external_id}/${q.season}: ${e.message}`);
    }
  }
}

const jobs: Record<string, (run: Run) => Promise<unknown>> = {
  daily,
  today: async (run) => fixtures(run, await api(run, `/fixtures?date=${day()}`)),
  details,
  backfill,
};

Deno.serve(async (req) => {
  const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
  const auth = await db.rpc("verify_ingest_secret", { token });
  if (auth.data !== true) return new Response("Unauthorized", { status: 401 });
  const job = new URL(req.url).searchParams.get("job") ?? "";
  if (!Object.hasOwn(jobs, job)) return new Response("Unknown job", { status: 400 });

  const today = ok(
    await db.from("ingestion_logs").select("requests").gte("started_at", day()),
  ) as any[];
  const run: Run = {
    requests: 0,
    rows: 0,
    used: today.reduce((n, r) => n + r.requests, 0),
    skipped: [],
  };
  const log = ok(
    await db.from("ingestion_logs").insert({ job, status: "running" }).select("id").single(),
  ) as any;
  let state = "success";
  try {
    if (!env("API_FOOTBALL_KEY")) throw new Error("API_FOOTBALL_KEY is not set");
    await jobs[job](run);
    if (run.skipped.length) state = "partial";
  } catch (e: any) {
    state = "failed";
    run.skipped.push(e.message);
  }
  await db
    .from("ingestion_logs")
    .update({
      status: state,
      requests: run.requests,
      rows: run.rows,
      message: run.skipped.join(" | ") || null,
      finished_at: new Date().toISOString(),
    })
    .eq("id", log.id);
  return Response.json({ job, status: state, requests: run.requests, rows: run.rows });
});
