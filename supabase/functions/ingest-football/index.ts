import { createClient } from "npm:@supabase/supabase-js@2";
import { num, status, uniq, valid } from "./map.ts";

const env = (k: string) => Deno.env.get(k);
const db = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!);
const SRC = "bigballsdata";
const LIMIT = Number(env("BIGBALLS_DAILY_LIMIT") ?? 1000);
const KEYS: Record<string, string> = {
  EPL: "epl", "La Liga": "laliga", "Serie A": "seriea", Bundesliga: "bundesliga",
  "Ligue 1": "ligue1", MLS: "mls", "UEFA Champions League": "ucl",
};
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

async function matches(run: Run, list: any[]) {
  const good = uniq(list.filter(valid), (m) => m.id);
  if (good.length < list.length)
    run.skipped.push(`${list.length - good.length} invalid or duplicate`);
  if (!good.length) return;
  const sides = uniq(good.flatMap((m) => [m.home, m.away]), (t: any) => t.id);
  const teams = await save(run, "teams", sides.map((t: any) => ({
    external_id: t.id, name: t.name, short_name: t.short_name, crest_url: t.logo_url,
    data_source: SRC, is_demo: false,
  })));
  const key = (m: any) => KEYS[m.league] ?? m.league;
  const comps = await save(run, "competitions", uniq(good, key).map((m) => ({
    external_id: key(m), name: m.league, data_source: SRC,
  })));
  const ids = await save(run, "fixtures", good.map((m) => ({
    external_id: m.id, competition: m.league, competition_id: comps.get(key(m)),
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

/** Pages through matches from every competition the provider holds. */
async function pages(run: Run, query: string, stop: (page: any[]) => boolean = () => false) {
  for (let offset = 0; offset < 6000; offset += 200) {
    const page = await api(run,
      `/v1/matches?sport=football&${query}&limit=200&offset=${offset}`);
    await matches(run, page);
    if (page.length < 200 || stop(page)) break;
  }
}

const jobs: Record<string, (run: Run) => Promise<unknown>> = {
  // results from roughly the last 400 days, plus all scheduled fixtures
  daily: (run) => each(run, ["finished", "scheduled"], (state) =>
    pages(run, `status=${state}`, (page) => state === "finished" &&
      page.some((m) => Date.parse(m.kickoff_utc) < Date.now() - 400 * 864e5))),

  today: (run) => each(run, [-1, 0, 1], (offset) => pages(run, `date=${day(offset)}`)),

  // statistics and events, newest finished matches first, each fetched once
  details: async (run) => {
    const due = ok(await db.from("fixtures")
      .select("id,external_id,home_team_id,away_team_id")
      .eq("data_source", SRC).eq("status", "finished").is("details_fetched_at", null)
      .order("kickoff_at", { ascending: false }).limit(15));
    const optional = (path: string) => api(run, path).catch((e) => {
      if (e.message.endsWith("HTTP 404")) return null; // not covered for this match
      throw e;
    });

    await each(run, due, async (f: any) => {
      const base = `/v1/matches/${f.external_id}`;
      const stats = await optional(`${base}/statistics?sport=football`);
      const events = (await optional(`${base}/events?sport=football`)) ?? [];
      // the provider may omit team ids, so home and away come from our fixture
      const sides: any[] = [[stats?.home, f.home_team_id], [stats?.away, f.away_team_id]];
      const rows = sides.flatMap(([side, team_id]) => Object.entries(side ?? {})
        .filter(([k, v]) =>
          !["team_id", "team_name"].includes(k) && !k.endsWith("_as_of") && num(v) !== null)
        .map(([k, v]) => ({
          fixture_id: f.id, team_id, player_id: null,
          statistic_key: k === "ball_possession" ? "possession" : k, value: num(v),
          period: "full_time", data_source: SRC, is_demo: false, observed_at: now(),
        })));
      await upsert(run, "statistics", rows,
        "fixture_id,team_id,player_id,statistic_key,period");

      if (events.length) {
        const named = uniq(
          events.filter((e: any) => e.player_id && e.player_name), (e: any) => e.player_id);
        const players = await save(run, "players", named.map((e: any) => ({
          external_id: e.player_id, name: e.player_name, data_source: SRC, is_demo: false,
        })));
        // events name the team instead of giving its id
        const teamOf = (name: string) =>
          sides.find(([side]) => side?.team_name === name)?.[1] ?? null;
        ok(await db.from("match_events").delete().eq("fixture_id", f.id));
        ok(await db.from("match_events").insert(events.map((e: any) => ({
          fixture_id: f.id, team_id: teamOf(e.team),
          player_id: players.get(e.player_id) ?? null, minute: e.elapsed,
          extra: e.elapsed_extra, type: e.event_type, detail: e.event_detail,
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