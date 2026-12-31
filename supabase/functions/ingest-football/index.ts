import { createClient } from "npm:@supabase/supabase-js@2";
import { byConflict, num, liveScoreOf, resultOf, statEntries, status, uniq, valid } from "./map.ts";
import { fromWorld } from "./world.ts";
import { createApi, each, paginate, type Run } from "./http.ts";

const env = (k: string) => Deno.env.get(k);
const db = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!);
const SRC = "bigballsdata";
const LIMIT = Number(env("BIGBALLS_DAILY_LIMIT") ?? 1000);
const KEYS: Record<string, string> = {
  EPL: "epl",
  "La Liga": "laliga",
  "Serie A": "seriea",
  Bundesliga: "bundesliga",
  "Ligue 1": "ligue1",
  MLS: "mls",
  "UEFA Champions League": "ucl",
};
const day = (o = 0) => new Date(Date.now() + o * 864e5).toISOString().slice(0, 10);
const now = () => new Date().toISOString();
const ok = ({ data, error }: any): any => {
  if (error) throw new Error(error.message);
  return data;
};
const api = createApi({ key: env("BIGBALLS_API_KEY") ?? "", limit: LIMIT });
const RESERVE = 200; // requests kept back for fixture refreshes
const sportmonks = createApi({
  key: env("SPORTMONKS_API_TOKEN") ?? "",
  limit: 500,
  header: "Authorization",
  base: "https://api.sportmonks.com/v3/football",
  read: (body) => body,
});

/** All of one day's fixtures, 50 per page. */
async function worldDay(run: Run, date: string) {
  for (let page = 1; page <= 40; page++) {
    const body = await sportmonks(
      run,
      `/fixtures/date/${date}?include=participants;scores;state;league.country&per_page=50&page=${page}`,
    );
    await matches(run, fromWorld(body.data ?? []), "sportmonks");
    if (!body.pagination?.has_more) break;
  }
}
const spare = (run: Run) => run.used + run.requests < LIMIT - RESERVE;

async function upsert(run: Run, table: string, rows: any[], onConflict: string) {
  rows = byConflict(rows, onConflict);
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    ok(await db.from(table).upsert(chunk, { onConflict }));
    run.rows += chunk.length;
  }
}

/** Upserts by provider id and returns provider id -> internal id. */
async function save(run: Run, table: string, rows: any[]) {
  const ids = new Map<string, string>();
  await upsert(run, table, rows, "external_id");
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100).map((r) => r.external_id);
    for (const r of ok(await db.from(table).select("id,external_id").in("external_id", part)))
      ids.set(r.external_id, r.id);
  }
  return ids;
}

async function matches(run: Run, list: any[], source = SRC) {
  const good = uniq(list.filter(valid), (m) => m.id);
  if (good.length < list.length)
    run.skipped.push(`${list.length - good.length} invalid or duplicate`);
  if (!good.length) return;
  const sides = uniq(
    good.flatMap((m) => [m.home, m.away]),
    (t: any) => t.id,
  );
  const teams = await save(
    run,
    "teams",
    sides.map((t: any) => ({
      external_id: t.id,
      name: t.name,
      short_name: t.short_name,
      crest_url: t.logo_url,
      data_source: source,
      is_demo: false,
    })),
  );
  const key = (m: any) => m.league_key ?? KEYS[m.league] ?? m.league;
  const comps = await save(
    run,
    "competitions",
    uniq(good, key).map((m) => ({
      external_id: key(m),
      name: m.league,
      data_source: source,
    })),
  );
  const ids = await save(
    run,
    "fixtures",
    good.map((m) => ({
      external_id: m.id,
      competition: m.league,
      competition_id: comps.get(key(m)),
      kickoff_at: m.kickoff_utc,
      status: status(m.status),
      ...liveScoreOf(m),
      home_team_id: teams.get(m.home.id),
      away_team_id: teams.get(m.away.id),
      data_source: source,
      is_demo: false,
    })),
  );
  await upsert(
    run,
    "match_results",
    good.filter(resultOf).map((m) => ({
      fixture_id: ids.get(m.id),
      ...resultOf(m),
      data_source: source,
      is_demo: false,
    })),
    "fixture_id",
  );
}

const pages = (run: Run, query: string, stop?: (page: any[]) => boolean) =>
  paginate(
    (offset) => api(run, `/v1/matches?sport=football&${query}&limit=200&offset=${offset}`),
    (page) => matches(run, page),
    stop,
  );

const optional = (run: Run, path: string) =>
  api(run, path).catch((e) => {
    if (e.message.endsWith("HTTP 404")) return null; // not covered
    throw e;
  });

const statRow = (
  fixture_id: string,
  team_id: string | null,
  player_id: string | null,
  e: object,
) => ({
  fixture_id,
  team_id,
  player_id,
  ...e,
  period: "full_time",
  data_source: SRC,
  is_demo: false,
  observed_at: now(),
});
const STAT_KEY = "fixture_id,team_id,player_id,statistic_key,period";

async function details(run: Run, f: any) {
  const base = `/v1/matches/${f.external_id}`;
  const stats = await optional(run, `${base}/statistics?sport=football`);
  const events = (await optional(run, `${base}/events?sport=football`)) ?? [];
  const lineup = await optional(run, `/v1/stored/matches/${f.external_id}/lineups?sport=football`);
  // the provider may omit team ids, so home and away come from our fixture
  const sides: any[] = [
    [stats?.home, f.home_team_id, lineup?.home ?? []],
    [stats?.away, f.away_team_id, lineup?.away ?? []],
  ];
  await upsert(
    run,
    "statistics",
    sides.flatMap(([side, team]) => statEntries(side).map((e) => statRow(f.id, team, null, e))),
    STAT_KEY,
  );

  const recent = Date.now() - Date.parse(f.kickoff_at) < 14 * 864e5;
  const listed = sides.flatMap(([, team, players]) =>
    players.filter((p: any) => p.player_id && p.name).map((p: any) => ({ ...p, team })),
  );
  const players = await save(
    run,
    "players",
    uniq(listed, (p: any) => p.player_id).map((p: any) => ({
      external_id: p.player_id,
      name: p.name,
      position: p.position,
      jersey_number: p.jersey_number,
      data_source: SRC,
      is_demo: false,
      ...(recent ? { current_team_id: p.team } : {}),
    })),
  );
  await upsert(
    run,
    "lineups",
    sides
      .filter(([, , list]) => list.length)
      .map(([, team, list]) => ({
        fixture_id: f.id,
        team_id: team,
        starters: list.filter((p: any) => p.starter),
        substitutes: list.filter((p: any) => !p.starter),
        updated_at: now(),
      })),
    "fixture_id,team_id",
  );

  if (events.length) {
    const others = events.filter(
      (e: any) => e.player_id && e.player_name && !players.has(e.player_id),
    );
    const added = await save(
      run,
      "players",
      uniq(others, (e: any) => e.player_id).map((e: any) => ({
        external_id: e.player_id,
        name: e.player_name,
        data_source: SRC,
        is_demo: false,
      })),
    );
    const teamOf = (name: string) => sides.find(([side]) => side?.team_name === name)?.[1] ?? null;
    ok(await db.from("match_events").delete().eq("fixture_id", f.id));
    ok(
      await db.from("match_events").insert(
        events.map((e: any) => ({
          fixture_id: f.id,
          team_id: teamOf(e.team),
          player_id: players.get(e.player_id) ?? added.get(e.player_id) ?? null,
          minute: e.elapsed,
          extra: e.elapsed_extra,
          type: e.event_type,
          detail: e.event_detail,
        })),
      ),
    );
  }
  ok(await db.from("fixtures").update({ details_fetched_at: now() }).eq("id", f.id));
}

async function playerStats(run: Run, p: any) {
  const data = await optional(run, `/v1/players/${p.external_id}/stats?sport=football`);
  const list: any[] = data?.matches ?? [];
  const ids = new Map<string, string>();
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100).map((m) => m.match_id);
    for (const f of ok(await db.from("fixtures").select("id,external_id").in("external_id", part)))
      ids.set(f.external_id, f.id);
  }
  const known = list.filter((m) => ids.has(m.match_id));
  await upsert(
    run,
    "statistics",
    known.flatMap((m) =>
      statEntries(m.stats).map((e) => statRow(ids.get(m.match_id)!, null, p.id, e)),
    ),
    STAT_KEY,
  );
  for (const season of new Set(known.map((m) => m.season).filter(Boolean)))
    ok(
      await db
        .from("fixtures")
        .update({ season: String(season) })
        .is("season", null)
        .in(
          "id",
          known.filter((m) => m.season === season).map((m) => ids.get(m.match_id)),
        ),
    );
  ok(await db.from("players").update({ stats_fetched_at: now() }).eq("id", p.id));
}

/** Refetches past dates that still hold unfinished or unscored matches. */
async function reconcile(run: Run) {
  const rows = ok(
    await db
      .from("fixtures")
      .select("kickoff_at")
      .eq("data_source", SRC)
      .in("status", ["scheduled", "live"])
      .lt("kickoff_at", new Date(Date.now() - 6 * 36e5).toISOString())
      .order("kickoff_at", { ascending: false })
      .limit(200),
  );
  const dates = [...new Set(rows.map((r: any) => r.kickoff_at.slice(0, 10)))].slice(0, 20);
  await each(run, dates, (date) => pages(run, `date=${date}`));
}

const jobs: Record<string, (run: Run) => Promise<unknown>> = {
  // results from roughly the last 400 days, all scheduled fixtures, then repairs
  daily: async (run) => {
    await each(run, ["finished", "scheduled"], (state) =>
      pages(
        run,
        `status=${state}`,
        (page) =>
          state === "finished" &&
          page.some((m) => Date.parse(m.kickoff_utc) < Date.now() - 400 * 864e5),
      ),
    );
    await reconcile(run);
  },
  today: (run) => each(run, [-1, 0, 1], (offset) => pages(run, `date=${day(offset)}`)),
  // only the dates that have a match in play or about to start
  live: async (run) => {
    const rows = ok(
      await db
        .from("fixtures")
        .select("kickoff_at")
        .eq("data_source", SRC)
        .gte("kickoff_at", new Date(Date.now() - 3 * 36e5).toISOString())
        .lte("kickoff_at", new Date(Date.now() + 5 * 60e3).toISOString()),
    );
    const dates = [...new Set(rows.map((r: any) => r.kickoff_at.slice(0, 10)))];
    await each(run, dates, (date) => pages(run, `date=${date}`));
  },
  world: (run) => each(run, [0, -1, 1], (offset) => worldDay(run, day(offset))),
  details: async (run) => {
    const due = ok(
      await db
        .from("fixtures")
        .select("id,external_id,home_team_id,away_team_id,kickoff_at")
        .eq("data_source", SRC)
        .eq("status", "finished")
        .is("details_fetched_at", null)
        .order("kickoff_at", { ascending: false })
        .limit(6),
    );
    await each(run, due, async (f) => {
      if (spare(run)) await details(run, f);
    });
  },
  players: async (run) => {
    const due = ok(
      await db
        .from("players")
        .select("id,external_id")
        .eq("data_source", SRC)
        .order("stats_fetched_at", { ascending: true, nullsFirst: true })
        .limit(6),
    );
    await each(run, due, async (p) => {
      if (spare(run)) await playerStats(run, p);
    });
  },
};

Deno.serve(async (req) => {
  const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
  const auth = await db.rpc("verify_ingest_secret", { token });
  if (auth.data !== true) return new Response("Unauthorized", { status: 401 });
  const job = new URL(req.url).searchParams.get("job") ?? "";
  if (!Object.hasOwn(jobs, job)) return new Response("Unknown job", { status: 400 });

  // each provider has its own daily allowance
  const query = db.from("ingestion_logs").select("requests").gte("started_at", day());
  const prior = ok(await (job === "world" ? query.eq("job", "world") : query.neq("job", "world")));
  const used = prior.reduce((n: number, r: any) => n + r.requests, 0);
  const run: Run = { requests: 0, rows: 0, used, skipped: [] };
  // recover runs that died, then take the lock: one running row per job
  ok(
    await db
      .from("ingestion_logs")
      .update({ status: "failed", message: "Abandoned run", finished_at: now() })
      .eq("job", job)
      .eq("status", "running")
      .lt("started_at", new Date(Date.now() - 10 * 60e3).toISOString()),
  );
  const lock = await db
    .from("ingestion_logs")
    .insert({ job, status: "running" })
    .select("id")
    .single();
  if (lock.error?.code === "23505")
    return Response.json({ job, status: "already running" }, { status: 409 });
  const log = ok(lock);
  let state = "success";
  try {
    const secret = job === "world" ? "SPORTMONKS_API_TOKEN" : "BIGBALLS_API_KEY";
    if (!env(secret)) throw new Error(`${secret} is not set`);
    await jobs[job](run);
    if (run.skipped.length) state = run.rows ? "partial" : "failed";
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
      message: run.skipped.join(" | ").slice(0, 2000) || null,
      finished_at: now(),
    })
    .eq("id", log.id);
  return Response.json({ job, status: state, requests: run.requests, rows: run.rows });
});