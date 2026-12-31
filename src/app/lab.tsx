/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase rows are untyped here */
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  AGENTS,
  simulateFixture,
  type Execution,
  type Report,
} from "../../supabase/functions/simulate/agents";
import {
  DEFAULTS,
  type Checkpoint,
  type ModelKind,
  type SimConfig,
} from "../../supabase/functions/simulate/core";
import { ReportView, type View } from "./report";
import { workerPool } from "./sim-pool";
import type { Data } from "./data";
import { Card, Empty, Page, Stats, Table } from "./ui";

// the simulation tables are newer than the generated database types
const db = supabase as unknown as SupabaseClient;
const input = "rounded-md border bg-card px-3 py-2 text-sm";
const button =
  "rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";
const read = async <T,>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as T;
};

type Run = {
  id: string;
  fixture_id: string;
  status: string;
  verification_status: string | null;
  iterations: number;
  seed: string;
  duration_ms: number | null;
  converged: boolean | null;
  expected_home: number;
  expected_away: number;
  reasons: string[] | null;
  error: string | null;
  created_at: string;
};

/** Rebuilds the report shape from the normalised tables. */
export async function readStored(run: Run): Promise<View> {
  const rows = <T,>(table: string) => read<T>(db.from(table).select("*").eq("run_id", run.id));
  const [results, agents, checks, scenarios] = await Promise.all([
    rows<any[]>("simulation_results"),
    rows<any[]>("agent_executions"),
    rows<any[]>("verification_results"),
    rows<any[]>("match_scenarios"),
  ]);
  const x = results[0];
  if (!x) throw new Error("This run has no stored results");
  const order = AGENTS.map((a) => a.id);
  return {
    ...x.detail,
    status: x.verification_status,
    reasons: run.reasons ?? [],
    runs: run.iterations,
    converged: !!run.converged,
    durationMs: run.duration_ms ?? 0,
    seed: run.seed,
    input: { lambdaHome: run.expected_home, lambdaAway: run.expected_away },
    initial: x.initial,
    markets: x.monte_carlo,
    analytic: x.analytic,
    final: x.final,
    intervals: x.confidence_intervals,
    executions: agents
      .map((e) => ({
        agentId: e.agent_id,
        status: e.status,
        attempts: e.attempts,
        durationMs: e.duration_ms,
        confidence: e.confidence,
        error: e.error,
      }))
      .sort((a, b) => order.indexOf(a.agentId) - order.indexOf(b.agentId)) as Execution[],
    checks,
    scenarios: scenarios.map((s) => ({ ...s, id: s.scenario_id })),
  };
}

function FixtureRun({ id, data }: { id: string; data: Data }) {
  const client = useQueryClient();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const match = data.matches.find((m) => m.id === id);
  const q = useQuery({
    queryKey: ["sim-fixture", id],
    queryFn: async () => {
      const [run] = await read<Run[]>(
        db
          .from("simulation_runs")
          .select("*")
          .eq("fixture_id", id)
          .eq("status", "completed")
          .order("created_at", { ascending: false })
          .limit(1),
      );
      return run ? await readStored(run) : null;
    },
  });
  const start = async () => {
    setBusy(true);
    setMessage("");
    const { data: body, error } = await supabase.functions.invoke<{ error?: string }>("simulate", {
      body: { fixtureId: id },
    });
    setBusy(false);
    setMessage(error ? `Could not run the simulation: ${error.message}` : (body?.error ?? ""));
    await client.invalidateQueries({ queryKey: ["sim-fixture", id] });
    await client.invalidateQueries({ queryKey: ["sim-runs"] });
  };
  return (
    <section className="space-y-4">
      <h2 className="font-display text-2xl font-semibold">
        {match ? (
          <Link className="underline" to="/matches/$id" params={{ id }}>
            {match.home?.name} v {match.away?.name}
          </Link>
        ) : (
          "Selected fixture"
        )}
      </h2>
      {q.error ? (
        <Empty>Could not load the run: {q.error.message}</Empty>
      ) : q.data === undefined ? (
        <p role="status" className="text-sm">
          Loading…
        </p>
      ) : q.data ? (
        <ReportView r={q.data} />
      ) : (
        <Empty>
          No simulation is stored for this match.{" "}
          <button className={button} disabled={busy} onClick={start}>
            {busy ? "Simulating…" : "Run simulation"}
          </button>
        </Empty>
      )}
      {message && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
    </section>
  );
}

function BrowserRun() {
  const [lh, setLh] = useState(1.4);
  const [la, setLa] = useState(1.1);
  const [model, setModel] = useState<ModelKind>("dixon-coles");
  const [max, setMax] = useState(100000);
  const [knockout, setKnockout] = useState(false);
  const [progress, setProgress] = useState<{ n: number; halfWidth: number } | null>(null);
  const [agents, setAgents] = useState<string[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const saved = useRef<{ key: string; checkpoint: Checkpoint } | null>(null);
  const [resumable, setResumable] = useState(false);

  const start = async () => {
    const config: SimConfig = {
      ...DEFAULTS,
      model,
      maxRuns: max,
      knockout,
      seed: "browser",
      parallel: Math.min(4, navigator.hardwareConcurrency || 1),
    };
    const source = { lambdaHome: lh, lambdaAway: la };
    const key = JSON.stringify([source, config]);
    const resume = saved.current?.key === key ? saved.current.checkpoint : undefined;
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setReport(null);
    setAgents([]);
    setError("");
    setResumable(false);
    let pool: ReturnType<typeof workerPool> | null = null;
    const batches = [...(resume?.batches ?? [])];
    try {
      pool = workerPool(source, config);
      const execute = async (indices: number[]) => {
        const fresh = await pool!.execute(indices);
        batches.push(...fresh);
        return fresh;
      };
      const result = await simulateFixture(
        source,
        config,
        {
          execute,
          signal: controller.signal,
          ...(resume ? { resume } : {}),
          onProgress: (p) => setProgress({ n: p.n, halfWidth: p.halfWidth }),
        },
        AGENTS,
        (e) => setAgents((a) => [...a, `${e.agentId}: ${e.status}`]),
      );
      if (controller.signal.aborted) {
        saved.current = { key, checkpoint: { batches } };
        setResumable(true);
      } else {
        saved.current = null;
        setReport(result);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      pool?.close();
      setRunning(false);
    }
  };
  return (
    <Card title="Try your own expected goals">
      <p className="mb-3 text-sm text-muted-foreground">
        Runs the same engine and agents in your browser. These runs reflect what you enter and are
        not saved.
      </p>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        {(
          [
            ["Home expected goals", lh, setLh],
            ["Away expected goals", la, setLa],
          ] as const
        ).map(([label, v, set]) => (
          <label key={label}>
            {label}: {v.toFixed(1)}
            <input
              className="block"
              type="range"
              min="0"
              max="5"
              step="0.1"
              value={v}
              onChange={(e) => set(+e.target.value)}
            />
          </label>
        ))}
        <label>
          Goal model
          <select
            className={`${input} block`}
            value={model}
            onChange={(e) => setModel(e.target.value as ModelKind)}
          >
            <option value="dixon-coles">Dixon-Coles</option>
            <option value="independent">Independent Poisson</option>
            <option value="bivariate">Correlated Poisson</option>
          </select>
        </label>
        <label>
          Simulation budget
          <select
            className={`${input} block`}
            value={max}
            onChange={(e) => setMax(+e.target.value)}
          >
            {[10000, 25000, 50000, 100000, 500000].map((x) => (
              <option key={x} value={x}>
                {x.toLocaleString()}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 py-2">
          <input
            type="checkbox"
            checked={knockout}
            onChange={(e) => setKnockout(e.target.checked)}
          />
          Knockout tie
        </label>
        <button className={button} disabled={running} onClick={start}>
          {resumable ? "Run or resume" : "Run simulation"}
        </button>
        {running && (
          <button className={input} onClick={() => abort.current?.abort()}>
            Cancel
          </button>
        )}
      </div>
      {(running || resumable) && progress && (
        <div className="mt-3 text-sm" role="status">
          <progress className="w-full" max={max} value={progress.n} />
          {progress.n.toLocaleString()} simulations, interval half-width{" "}
          {(progress.halfWidth * 100).toFixed(2)} points
          {resumable && ". Cancelled; run again with the same settings to resume."}
        </div>
      )}
      {agents.length > 0 && running && <p className="text-xs">{agents.join(", ")}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {report && (
        <div className="mt-4 space-y-4">
          <ReportView r={{ ...report, seed: report.config.seed }} />
        </div>
      )}
    </Card>
  );
}

export function SimulationLab({ fixture }: { fixture: string | undefined }) {
  const [picked, setPicked] = useState(fixture ?? "");
  const runs = useQuery({
    queryKey: ["sim-runs"],
    refetchInterval: 10_000,
    queryFn: async () => {
      const count = async (status?: string) => {
        let q = db.from("simulation_runs").select("id", { count: "exact", head: true });
        if (status) q = q.eq("verification_status", status);
        const { count: n, error } = await q;
        if (error) throw new Error(error.message);
        return n ?? 0;
      };
      const [list, total, verified, warned] = await Promise.all([
        read<Run[]>(
          db
            .from("simulation_runs")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(200),
        ),
        count(),
        count("VERIFIED"),
        count("VERIFIED_WITH_WARNING"),
      ]);
      return { list, total, verified, warned };
    },
  });
  return (
    <Page title="Simulation laboratory">
      {(d) => {
        const list = runs.data?.list ?? [];
        const title = (id: string) => {
          const m = d.matches.find((x) => x.id === id);
          return m ? `${m.home?.name} v ${m.away?.name}` : id.slice(0, 8);
        };
        const open = (r: Run) => (
          <button className="underline" onClick={() => setPicked(r.fixture_id)}>
            {title(r.fixture_id)}
          </button>
        );
        const active = list.filter((r) => r.status === "running");
        const bad = list.filter(
          (r) =>
            r.status === "failed" ||
            (r.verification_status && !r.verification_status.startsWith("VERIFIED")),
        );
        const upcoming = d.matches
          .filter((m) => !m.result && m.prediction && Date.parse(m.kickoff_at) > Date.now())
          .slice(0, 200);
        return (
          <>
            {runs.error && <Empty>Could not load simulation history: {runs.error.message}</Empty>}
            <Stats
              items={[
                ["Stored runs", runs.data?.total ?? "–"],
                ["Verified", runs.data ? runs.data.verified + runs.data.warned : "–"],
                ["Active now", active.length],
                [
                  "Simulations in latest runs",
                  list.reduce((s, r) => s + r.iterations, 0).toLocaleString(),
                ],
              ]}
            />
            <select
              className={`${input} max-w-full`}
              aria-label="Fixture to inspect"
              value={picked}
              onChange={(e) => setPicked(e.target.value)}
            >
              <option value="">Choose a fixture to inspect</option>
              {picked && !upcoming.some((m) => m.id === picked) && (
                <option value={picked}>{title(picked)}</option>
              )}
              {upcoming.map((m) => (
                <option key={m.id} value={m.id}>
                  {title(m.id)}, {new Date(m.kickoff_at).toLocaleDateString()}
                </option>
              ))}
            </select>
            {picked && <FixtureRun key={picked} id={picked} data={d} />}
            {active.length > 0 && (
              <Card title="Active runs">
                <Table
                  head={["Match", "Started", "Progress"]}
                  rows={active.map((r) => [
                    open(r),
                    new Date(r.created_at).toLocaleTimeString(),
                    "Running",
                  ])}
                />
              </Card>
            )}
            <Card title="Simulation history">
              <div className="max-h-96 overflow-y-auto">
                <Table
                  head={["Match", "Status", "Simulations", "Time", "Run at"]}
                  empty="No simulations stored yet."
                  rows={list.map((r) => [
                    open(r),
                    (r.verification_status ?? r.status).replaceAll("_", " "),
                    r.iterations.toLocaleString(),
                    r.duration_ms == null ? "–" : `${r.duration_ms} ms`,
                    new Date(r.created_at).toLocaleString(),
                  ])}
                />
              </div>
            </Card>
            <Card title="Failed or unverified runs">
              <Table
                head={["Match", "Status", "Why"]}
                empty="No failures among the latest runs."
                rows={bad.map((r) => [
                  open(r),
                  r.verification_status ?? r.status,
                  r.error ?? r.reasons?.join("; ") ?? "–",
                ])}
              />
            </Card>
            <BrowserRun />
          </>
        );
      }}
    </Page>
  );
}
