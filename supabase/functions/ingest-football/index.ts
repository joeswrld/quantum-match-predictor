import { createClient } from "npm:@supabase/supabase-js@2";
import { num, status, uniq, valid } from "./map.ts";

const env = (k: string) => Deno.env.get(k);
const db = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!);
const SRC = "bigballsdata";
const LIMIT = Number(env("BIGBALLS_DAILY_LIMIT") ?? 1000);
const LEAGUES = ["epl", "laliga", "seriea", "bundesliga", "ligue1", "ucl", "mls"];
const day = (o = 0) => new Date(Date.now() + o * 864e5).toISOString().slice(0, 10);
const now = () => new Date().toISOString();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ok = ({ data, error }: any): any => {
  if (error) throw new Error(error.message);
  return data;
};
type Run = { requests: number; rows: number; used: number; skipped: string[] };

async function api(run: Run, path: string): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    if (run.used + run.requests >= LIMIT) throw new Error("Daily request budget reached");
    if (run.requests) await wait(700); // free plan: 100 requests/minute
    run.requests++;
    let res: Response | undefined;
    try {
      res = await fetch(`https://api.bigballsdata.com${path}`, {
        headers: { "x-api-key": env("BIGBALLS_API_KEY")! },
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) return (await res.json()).data;
    } catch {
      res = undefined; // network failure or timeout: retry
    }
    const temporary = !res || res.status === 429 || res.status >= 500;
    const after = Number(res?.headers.get("retry-after")) || attempt * 3;
    if (!temporary || attempt === 3 || after > 60)
      throw new Error(`${path}: ${res ? `HTTP ${res.status}` : "network error"}`);
    await wait(after * 1000);
  }
}

async function upsert(run: Run, table: string, rows: any[], onConflict: string) {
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

async function matches(run: Run, league: string, list: any[]) {
  const good = uniq(list.filter(valid), (m) => m.id);
  if (good.length < list.length)
    run.skipped.push(`${league}: ${list.length - good.length} invalid or duplicate`);
  if (!good.length) return;
  const sides = uniq(good.flatMap((m) => [m.home, m.away]), (t: any) => t.id);
  const teams = await save(run, "teams", sides.map((t: any) => ({
    external_id: t.id, name: t.name, short_name: t.short_name, crest_url: t.logo_url,
    data_source: SRC, is_demo: false,
  })));
  const comps = await save(run, "competitions", [
    { external_id: league, name: good[0].league, data_source: SRC },
  ]);
  const ids = await save(run, "fixtures", good.map((m) => ({
    external_id: m.id, competition: m.league, competition_id: comps.get(league),
    kickoff_at: m.kickoff_utc, status: status(m.status), home_team_id: teams.get(m.home.id),
    away_team_id: teams.get(m.away.id), data_source: SRC, is_demo: false,
  })));
  await upsert(run, "match_results", good
    .filter((m) => m.status === "finished" && m.score?.home != null && m.score?.away != null)
    .map((m) => ({
      fixture_id: ids.get(m.id), home_score: m.score.home, away_score: m.score.away,
      data_source: SRC, is_demo: false,
    })), "fixture_id");
}

/** Runs one task per item so that a single failure does not stop the rest. */
async function each<T>(run: Run, items: T[], task: (item: T) => Promise<unknown>) {
  for (const item of items) {
    try {
      await task(item);
    } catch (e: any) {
      run.skipped.push(e.message);
    }
  }
}

const list = (league: string, query: string) =>
  `/v1/matches?sport=football&league=${league}&${query}`;

const jobs: Record<string, (run: Run) => Promise<unknown>> = {
  // whole current season: past results and future fixtures
  daily: (run) => each(run, LEAGUES, async (league) => {
    const all: any[] = [];
    for (let offset = 0; offset < 1000; offset += 200) {
      const page = await api(run, list(league, `limit=200&offset=${offset}`));
      all.push(...page);
      if (page.length < 200) break;
    }
    await matches(run, league, all);
  }),

  // yesterday, today and tomorrow on the first run of each hour, otherwise today only
  today: (run) => each(run, LEAGUES, async (league) => {
    for (const offset of new Date().getUTCMinutes() < 30 ? [-1, 0, 1] : [0])
      await matches(run, league, await api(run, list(league, `date=${day(offset)}`)));
  }),

  details: async (run) => {
    const due = ok(await db.from("fixtures").select("id,external_id").eq("data_source", SRC)
      .gte("kickoff_at", new Date(Date.now() - 3 * 864e5).toISOString())
      .lte("kickoff_at", now())
      .order("details_fetched_at", { nullsFirst: true }).limit(8));

    await each(run, due, async (f: any) => {
      const base = `/v1/matches/${f.external_id}`;
      const stats = await api(run, `${base}/statistics?sport=football`);
      const events = (await api(run, `${base}/events?sport=football`)) ?? [];
      const sides = [stats?.home, stats?.away].filter((s) => s?.team_id);
      const found = ok(await db.from("teams").select("id,external_id")
        .in("external_id", sides.map((s) => s.team_id)));
      const teams = new Map<string, string>(found.map((t: any) => [t.external_id, t.id]));

      const rows = sides.flatMap((s) => Object.entries(s)
        .filter(([k, v]) =>
          !["team_id", "team_name"].includes(k) && !k.endsWith("_as_of") && num(v) !== null)
        .map(([k, v]) => ({
          fixture_id: f.id, team_id: teams.get(s.team_id), player_id: null,
          statistic_key: k === "ball_possession" ? "possession" : k, value: num(v),
          period: "full_time", data_source: SRC, is_demo: false, observed_at: now(),
        }))).filter((r) => r.team_id);
      await upsert(run, "statistics", rows,
        "fixture_id,team_id,player_id,statistic_key,period");

      if (events.length) {
        const named = uniq(
          events.filter((e: any) => e.player_id && e.player_name), (e: any) => e.player_id);
        const players = await save(run, "players", named.map((e: any) => ({
          external_id: e.player_id, name: e.player_name, data_source: SRC, is_demo: false,
        })));
        ok(await db.from("match_events").delete().eq("fixture_id", f.id));
        ok(await db.from("match_events").insert(events.map((e: any) => ({
          fixture_id: f.id, team_id: teams.get(e.team_id) ?? null,
          player_id: players.get(e.player_id) ?? null, minute: e.elapsed,
          extra: e.elapsed_extra, type: e.event_type ?? e.type, detail: e.event_detail,
        }))));
      }
      ok(await db.from("fixtures").update({ details_fetched_at: now() }).eq("id", f.id));
    });
  },
};

Deno.serve(async (req) => {
  const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
  const auth = await db.rpc("verify_ingest_secret", { token });
  if (auth.data !== true) return new Response("Unauthorized", { status: 401 });
  const job = new URL(req.url).searchParams.get("job") ?? "";
  if (!Object.hasOwn(jobs, job)) return new Response("Unknown job", { status: 400 });

  const prior = ok(await db.from("ingestion_logs").select("requests").gte("started_at", day()));
  const used = prior.reduce((n: number, r: any) => n + r.requests, 0);
  const run: Run = { requests: 0, rows: 0, used, skipped: [] };
  const log = ok(await db.from("ingestion_logs")
    .insert({ job, status: "running" }).select("id").single());
  let state = "success";
  try {
    if (!env("BIGBALLS_API_KEY")) throw new Error("BIGBALLS_API_KEY is not set");
    await jobs[job](run);
    if (run.skipped.length) state = run.rows ? "partial" : "failed";
  } catch (e: any) {
    state = "failed";
    run.skipped.push(e.message);
  }
  await db.from("ingestion_logs").update({
    status: state, requests: run.requests, rows: run.rows,
    message: run.skipped.join(" | ").slice(0, 2000) || null, finished_at: now(),
  }).eq("id", log.id);
  return Response.json({ job, status: state, requests: run.requests, rows: run.rows });
});