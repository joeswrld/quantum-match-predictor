/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase rows are untyped here */
// Runs the pipeline on stored inputs and saves it. The caller can only name a fixture: expected
// goals and seed come from the database, so a public request cannot fabricate a result.
import { createClient } from "npm:@supabase/supabase-js@2";
import { AGENTS, simulateFixture } from "./agents.ts";
import { ENGINE_VERSION } from "./core.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
const ok = ({ data, error }: any): any => {
  if (error) throw new Error(error.message);
  return data;
};
const log = (event: string, detail: object) => console.log(JSON.stringify({ event, ...detail }));
const PER_INVOCATION = 3; // keeps one call inside the platform's CPU limit

async function firstHalfShare() {
  const goals = () =>
    db.from("match_events").select("id", { count: "exact", head: true }).eq("type", "Goal");
  const [all, first] = await Promise.all([goals(), goals().lte("minute", 45)]);
  return all.count && all.count >= 200
    ? Math.round((100 * (first.count ?? 0)) / all.count) / 100
    : null;
}

async function run(fixtureId: string, priority: number) {
  const fixture = ok(
    await db.from("fixtures").select("id,kickoff_at,is_demo").eq("id", fixtureId).maybeSingle(),
  );
  if (!fixture || fixture.is_demo) return { code: 404, body: { error: "Unknown fixture" } };
  const [p] = ok(
    await db
      .from("match_predictions")
      .select("*")
      .eq("fixture_id", fixtureId)
      .eq("is_backtest", false)
      .lt("as_of", fixture.kickoff_at)
      .order("id", { ascending: false })
      .limit(1),
  );
  if (!p)
    return {
      code: 200,
      body: {
        status: "INSUFFICIENT_DATA",
        error: "No prediction was made for this match before kickoff",
      },
    };

  const runKey = `${ENGINE_VERSION}|${fixtureId}|${p.id}`;
  const stale = new Date(Date.now() - 5 * 60e3).toISOString();
  // a failed or abandoned attempt may be retried
  ok(
    await db
      .from("simulation_runs")
      .delete()
      .eq("run_key", runKey)
      .or(`status.eq.failed,and(status.eq.running,created_at.lt.${stale})`),
  );
  const seed = `${fixtureId}:${p.id}`;
  const claim = await db
    .from("simulation_runs")
    .insert({
      run_key: runKey,
      fixture_id: fixtureId,
      prediction_id: p.id,
      engine_version: ENGINE_VERSION,
      model_version: p.model_version,
      seed,
      priority,
      status: "running",
      expected_home: p.lambda_home,
      expected_away: p.lambda_away,
    })
    .select("id")
    .single();
  if (claim.error?.code === "23505") {
    const existing = ok(
      await db
        .from("simulation_runs")
        .select("id,status,verification_status")
        .eq("run_key", runKey)
        .single(),
    );
    return {
      code: 200,
      body: {
        runId: existing.id,
        status: existing.verification_status ?? existing.status,
        reused: true,
      },
    };
  }
  const { id } = ok(claim);
  try {
    const report = await simulateFixture(
      {
        lambdaHome: p.lambda_home,
        lambdaAway: p.lambda_away,
        pHome: p.p_home,
        pDraw: p.p_draw,
        pAway: p.p_away,
        pOver15Dc: p.p_over15_dc,
        completeness: p.completeness,
        inputs: p.inputs,
      },
      { seed, firstHalfShare: await firstHalfShare() },
    );
    const agents = AGENTS.map((a) => ({
      agent_id: a.id,
      name: a.name,
      version: a.version,
      role: a.role,
      evaluation_rule: a.rule,
    }));
    ok(await db.rpc("save_simulation", { p_run: id, p: { ...report, agents } }));
    log("simulation_saved", {
      id,
      fixtureId,
      status: report.status,
      runs: report.runs,
      ms: report.durationMs,
    });
    return {
      code: 200,
      body: { runId: id, status: report.status, runs: report.runs, checksum: report.checksum },
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log("simulation_failed", { id, fixtureId, message });
    await db
      .from("simulation_runs")
      .update({ status: "failed", error: message, finished_at: new Date().toISOString() })
      .eq("id", id);
    return { code: 500, body: { runId: id, status: "failed", error: message } };
  }
}

/** Upcoming fixtures whose newest prediction has no run yet, soonest kickoff first. */
async function queue() {
  const due: string[] = ok(
    await db.rpc("simulation_queue", { p_engine: ENGINE_VERSION, p_limit: PER_INVOCATION }),
  ).map((r: any) => r.fixture_id);
  const results = [];
  for (const [i, id] of due.entries()) results.push((await run(id, PER_INVOCATION - i)).body);
  return results;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  try {
    if (new URL(req.url).searchParams.get("job") === "queue") {
      const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
      if ((await db.rpc("verify_ingest_secret", { token })).data !== true)
        return reply({ error: "Unauthorized" }, 401);
      return reply({ results: await queue() });
    }
    const fixtureId = (await req.json().catch(() => ({})))?.fixtureId;
    if (typeof fixtureId !== "string" || !/^[0-9a-f-]{36}$/i.test(fixtureId))
      return reply({ error: "fixtureId is required" }, 400);
    const { code, body } = await run(fixtureId, 10);
    return reply(body, code);
  } catch (e) {
    log("request_failed", { message: e instanceof Error ? e.message : String(e) });
    return reply({ error: "The simulation could not be started" }, 500);
  }
});
