import { Fits, MathReport } from "./fits";
import { Calibration } from "./calibration";
import { StrongestPick } from "./strongest";
import { FILTERS, usePublished } from "./published-data";
import { Published } from "./published";
import { QuantumRun } from "./quantum-run";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useRecords, type Match, type Stat, countryOf } from "./data";
import { ModelBacktest, ModelPrediction } from "./prediction";
import { pct, poisson, score, wilson } from "./math";
import {
  clean,
  RecentComparison,
  RecentGoals,
  RecentLineups,
  useRecent,
  type Side,
} from "./recent";
import { Bar, Card, Empty, Grid, Matches, Page, Stats, Table } from "./ui";

const input = "rounded-md border bg-card px-3 py-2 text-sm";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA");
const offset = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};
// a match counts as upcoming until three hours after kickoff, so games in play stay listed
const started = (m: Match) => Date.parse(m.kickoff_at) < Date.now() - 3 * 36e5;
const heading = (iso: string) =>
  new Date(iso).toLocaleDateString([], {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
const title = (m: Match) => `${m.home?.name ?? "?"} v ${m.away?.name ?? "?"}`;
const matchLink = (m: Match) => (
  <Link className="underline" to="/matches/$id" params={{ id: m.id }}>
    {title(m)}
  </Link>
);
const json = (v: unknown) =>
  v == null ? "–" : <code className="text-xs break-all">{JSON.stringify(v)}</code>;

export const Dashboard = () => (
  <Page title="Dashboard">
    {(d) => {
      const s = score(d.matches);
      return (
        <>
          <Stats
            items={[
              ["Fixtures", d.matches.length],
              ["With predictions", d.matches.filter((m) => m.prediction).length],
              ["Result accuracy", pct(s.accuracy)],
              ["Brier score", s.brier?.toFixed(3) ?? "–"],
            ]}
          />
          <h2 className="font-display text-2xl font-semibold">Upcoming matches</h2>
          <Matches list={d.matches.filter((m) => !m.result && !started(m)).slice(0, 6)} />
          <Card title="Platform activity">
            <Table
              head={["Record", "Count"]}
              rows={[
                ["Teams", d.teams.length],
                ["Players", d.players.length],
                ["Predictions", d.predictions.length],
                ["Simulations", d.simulations.length],
                ["Quantum experiments", d.quantum_experiments.length],
              ]}
            />
          </Card>
        </>
      );
    }}
  </Page>
);

export const Day = ({ name, shift }: { name: string; shift: number }) => (
  <Page title={name}>
    {(d) => {
      const list = d.matches.filter((m) => day(m.kickoff_at) === offset(shift));
      const s = score(list);
      return (
        <>
          {shift < 0 && (
            <Stats
              items={[
                ["Matches", list.length],
                ["Scored predictions", s.n],
                ["Accuracy", pct(s.accuracy)],
                ["Brier score", s.brier?.toFixed(3) ?? "–"],
              ]}
            />
          )}
          <Matches list={list} />
        </>
      );
    }}
  </Page>
);

/** Matches in time order under date headings: soonest fixtures first, or latest results first. */
function Timeline({ list, oneDay }: { list: Match[]; oneDay: boolean }) {
  const [past, setPast] = useState(false);
  const [limit, setLimit] = useState(60);
  const sorted = oneDay
    ? list
    : past
      ? list.filter(started).reverse()
      : list.filter((m) => !started(m));
  const days = new Map<string, Match[]>();
  for (const m of sorted.slice(0, limit)) {
    const key = heading(m.kickoff_at);
    days.set(key, [...(days.get(key) ?? []), m]);
  }
  return (
    <>
      {!oneDay && (
        <div className="flex gap-2">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              className={`${input} ${past === value ? "border-primary font-semibold" : ""}`}
              aria-pressed={past === value}
              onClick={() => {
                setPast(value);
                setLimit(60);
              }}
            >
              {value ? "Results" : "Upcoming"}
            </button>
          ))}
        </div>
      )}
      {!sorted.length && <Matches list={[]} />}
      {[...days].map(([name, matches]) => (
        <section key={name} className="space-y-3">
          <h2 className="font-display text-2xl font-semibold">{name}</h2>
          <Matches list={matches} />
        </section>
      ))}
      {sorted.length > limit && (
        <button className={input} onClick={() => setLimit(limit + 60)}>
          Show more matches
        </button>
      )}
    </>
  );
}

export const AllMatches = () => {
  const [q, setQ] = useState("");
  const [date, setDate] = useState("");
  const [league, setLeague] = useState("");
  const [country, setCountry] = useState("");
  const [market, setMarket] = useState("");
  const published = usePublished();
  return (
    <Page title="All matches">
      {(d) => (
        <>
          <StrongestPick matches={d.matches} />
          <div className="flex flex-wrap gap-2">
            <input
              className={input}
              placeholder="Search team"
              aria-label="Search team"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <input
              className={input}
              type="date"
              aria-label="Date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <select
              className={input}
              aria-label="Country"
              value={country}
              onChange={(e) => {
                setCountry(e.target.value);
                setLeague("");
              }}
            >
              <option value="">All countries</option>
              {[...new Set(d.matches.map((m) => countryOf(m.competition)))].sort().map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select
              className={input}
              aria-label="League"
              value={league}
              onChange={(e) => setLeague(e.target.value)}
            >
              <option value="">All leagues</option>
              {[...new Set(d.matches.map((m) => m.competition))]
                .filter((c) => !country || countryOf(c) === country)
                .sort()
                .map((c) => (
                  <option key={c}>{c}</option>
                ))}
            </select>
            <select
              className={input}
              aria-label="Prediction"
              value={market}
              onChange={(e) => setMarket(e.target.value)}
            >
              <option value="">All predictions</option>
              {Object.keys(FILTERS).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <button
              className={input}
              onClick={() => {
                setMarket("");
                setQ("");
                setDate("");
                setLeague("");
                setCountry("");
              }}
            >
              Clear filters
            </button>
          </div>
          <Timeline
            key={[q, date, country, league, market].join("|")}
            oneDay={!!date}
            list={d.matches.filter(
              (m) =>
                `${title(m)} ${m.competition}`.toLowerCase().includes(q.toLowerCase()) &&
                (!date || day(m.kickoff_at) === date) &&
                (!country || countryOf(m.competition) === country) &&
                (!league || m.competition === league) &&
                (!market || (published.has(m.id) && FILTERS[market]!(published.get(m.id)!))),
            )}
          />
        </>
      )}
    </Page>
  );
};

// these tables and views are newer than the generated database types
const db = supabase as unknown as SupabaseClient;
const label = (key: string) => key.replaceAll("_", " ");

function Records<T>({
  query,
  children,
}: {
  query: { data?: T[] | undefined; error: Error | null };
  children: (rows: T[]) => ReactNode;
}) {
  if (query.error) return <Empty>Could not load: {query.error.message}</Empty>;
  if (!query.data)
    return (
      <p role="status" className="text-sm">
        Loading…
      </p>
    );
  return <>{children(query.data)}</>;
}

function MatchRecords({ m }: { m: Match }) {
  const stats = useRecords<Stat>(["stats", m.id], () =>
    db.from("statistics").select("*").eq("fixture_id", m.id).is("player_id", null),
  );
  const events = useRecords<{
    id: number;
    minute: number | null;
    type: string;
    detail: string | null;
    team_id: string | null;
    players: { name: string } | null;
  }>(["events", m.id], () =>
    db.from("match_events").select("*, players(name)").eq("fixture_id", m.id).order("minute"),
  );
  const lineups = useRecords<{ team_id: string; starters: { name: string }[] }>(
    ["lineups", m.id],
    () => db.from("lineups").select("*").eq("fixture_id", m.id),
  );
  const meetings = useRecords<{
    id: string;
    kickoff_at: string;
    home_team_id: string;
    home_score: number;
    away_score: number;
  }>(["h2h", m.id], () =>
    db
      .from("historical_matches")
      .select("*")
      .in("home_team_id", [m.home_team_id, m.away_team_id])
      .in("away_team_id", [m.home_team_id, m.away_team_id])
      .lt("kickoff_at", m.kickoff_at)
      .order("kickoff_at", { ascending: false })
      .limit(10),
  );
  const recent = useRecent(m);
  const fallback = (show: (sides: Side[]) => ReactNode) =>
    recent.error ? (
      <Empty>Could not load earlier matches: {recent.error.message}</Empty>
    ) : recent.data ? (
      show(recent.data)
    ) : (
      <p role="status" className="text-sm">
        Loading…
      </p>
    );
  const name = (id: string | null) =>
    id === m.home_team_id
      ? (m.home?.name ?? "Home")
      : id === m.away_team_id
        ? (m.away?.name ?? "Away")
        : "–";
  return (
    <>
      <Card title="Team comparison">
        <Records query={stats}>
          {(rows) =>
            rows.length ? (
              <Table
                head={["Statistic", name(m.home_team_id), name(m.away_team_id)]}
                rows={[...new Set(rows.map((r) => r.statistic_key))].map((k) => [
                  label(k),
                  ...[m.home_team_id, m.away_team_id].map(
                    (t) => rows.find((r) => r.team_id === t && r.statistic_key === k)?.value ?? "–",
                  ),
                ])}
              />
            ) : (
              fallback((sides) => <RecentComparison m={m} sides={sides} />)
            )
          }
        </Records>
      </Card>
      <Card title="Goals and events">
        <Records query={events}>
          {(rows) =>
            rows.length ? (
              <Table
                head={["Minute", "Team", "Player", "Event"]}
                rows={rows.map((e) => [
                  e.minute ?? "–",
                  name(e.team_id),
                  clean(e.players?.name ?? "–"),
                  e.detail ?? e.type,
                ])}
              />
            ) : (
              fallback((sides) => <RecentGoals m={m} sides={sides} />)
            )
          }
        </Records>
      </Card>
      <Card title="Starting lineups">
        <Records query={lineups}>
          {(rows) =>
            rows.length ? (
              <Table
                head={["Team", "Players"]}
                rows={rows.map((l) => [
                  name(l.team_id),
                  clean((l.starters ?? []).map((p) => p.name).join(", ")),
                ])}
              />
            ) : (
              fallback((sides) => <RecentLineups m={m} sides={sides} />)
            )
          }
        </Records>
      </Card>
      <Card title="Head to head">
        <Records query={meetings}>
          {(rows) => (
            <Table
              head={["Date", "Home", "Score", "Away"]}
              empty="No earlier meetings stored."
              rows={rows.map((r) => [
                day(r.kickoff_at),
                name(r.home_team_id),
                `${r.home_score}-${r.away_score}`,
                name(r.home_team_id === m.home_team_id ? m.away_team_id : m.home_team_id),
              ])}
            />
          )}
        </Records>
      </Card>
    </>
  );
}

function TeamRecord({ id }: { id: string }) {
  const record = useRecords<Record<string, number>>(["team", id], () =>
    db.from("team_performance").select("*").eq("team_id", id),
  );
  return (
    <Records query={record}>
      {(rows) => (
        <Table
          head={["Statistic", "Value"]}
          empty="No completed matches stored."
          rows={Object.entries(rows[0] ?? {})
            .filter(([k]) => k !== "team_id")
            .map(([k, v]) => [label(k), v])}
        />
      )}
    </Records>
  );
}

function PlayerRecords({ id, matches }: { id: string; matches: Match[] }) {
  const stats = useRecords<Stat>(["player", id], () =>
    db
      .from("statistics")
      .select("*")
      .eq("player_id", id)
      .order("observed_at", { ascending: false })
      .limit(1000),
  );
  return (
    <Records query={stats}>
      {(rows) => (
        <Table
          head={["Statistic", "Value", "Match"]}
          empty="No player statistics stored yet."
          rows={rows.map((s) => {
            const m = matches.find((x) => x.id === s.fixture_id);
            return [label(s.statistic_key), s.value, m ? matchLink(m) : "Older match"];
          })}
        />
      )}
    </Records>
  );
}

export const MatchDetails = ({ id }: { id: string }) => (
  <Page title="Match details">
    {(d) => {
      const m = d.matches.find((x) => x.id === id);
      if (!m)
        return (
          <Empty>
            Match not found.{" "}
            <Link to="/matches" className="underline">
              Browse matches
            </Link>
          </Empty>
        );
      const p = m.prediction,
        h = p?.predicted_home_goals,
        a = p?.predicted_away_goals,
        model = h != null && a != null ? poisson(Number(h), Number(a)) : null;
      return (
        <>
          <Matches list={[m]} />
          <p className="flex gap-4 text-sm underline">
            <Link to="/teams/$id" params={{ id: m.home_team_id }}>
              Home team profile
            </Link>
            <Link to="/teams/$id" params={{ id: m.away_team_id }}>
              Away team profile
            </Link>
            <Link to="/simulation" search={{ fixture: m.id }}>
              Simulation laboratory
            </Link>
          </p>
          <Published fixtureId={m.id} />
          <MathReport fixtureId={m.id} />
          <ModelPrediction fixtureId={m.id} kickoff={m.kickoff_at} />
          {model ? (
            <>
              <Stats
                items={[
                  ["Home expected goals", Number(h).toFixed(2)],
                  ["Away expected goals", Number(a).toFixed(2)],
                  ["Over 1.5 goals", pct(model.over)],
                  ["Under 1.5 goals", pct(model.under)],
                ]}
              />
              <Card title="Likeliest scorelines">
                {model.top.map((s) => (
                  <Bar key={s.score} label={s.score} value={s.p} />
                ))}
                <p className="text-xs text-muted-foreground">
                  Goal and scoreline figures are derived from the stored expected goals with an
                  independent Poisson model. They can differ from the stored home, draw and away
                  probabilities.
                </p>
              </Card>
            </>
          ) : null}
          <MatchRecords m={m} />
        </>
      );
    }}
  </Page>
);

export const Directory = ({ kind }: { kind: "teams" | "players" }) => {
  const [q, setQ] = useState("");
  return (
    <Page title={kind === "teams" ? "Teams" : "Players"}>
      {(d) => {
        const list = d[kind].filter((x) => x.name.toLowerCase().includes(q.toLowerCase()));
        return (
          <>
            <input
              className={input}
              placeholder="Search by name"
              aria-label="Search by name"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {list.length ? (
              <div className="grid gap-2 sm:grid-cols-3">
                {list.slice(0, 200).map((x) => (
                  <Link
                    key={x.id}
                    to={kind === "teams" ? "/teams/$id" : "/players/$id"}
                    params={{ id: x.id }}
                    className="rounded-lg border bg-card p-4 hover:border-primary"
                  >
                    {x.name}
                  </Link>
                ))}
              </div>
            ) : (
              <Empty>No {kind} found.</Empty>
            )}
          </>
        );
      }}
    </Page>
  );
};

export const TeamProfile = ({ id }: { id: string }) => (
  <Page title="Team profile">
    {(d) => {
      const t = d.teams.find((x) => x.id === id);
      if (!t)
        return (
          <Empty>
            Team not found.{" "}
            <Link to="/teams" className="underline">
              All teams
            </Link>
          </Empty>
        );
      const all = d.matches.filter((m) => m.home_team_id === id || m.away_team_id === id);
      const played = all
        .flatMap((m) => {
          if (!m.result) return [];
          const home = m.home_team_id === id;
          const f = home ? m.result.home_score : m.result.away_score,
            ag = home ? m.result.away_score : m.result.home_score;
          return [{ m, f, ag, r: f > ag ? "W" : f === ag ? "D" : "L" }];
        })
        .reverse();
      return (
        <>
          <h2 className="font-display text-2xl">{t.name}</h2>
          <Stats
            items={[
              ["Played", played.length],
              [
                "Form, newest first",
                played
                  .slice(0, 5)
                  .map((x) => x.r)
                  .join(" ") || "–",
              ],
              ["Goals for", played.reduce((s, x) => s + x.f, 0)],
              ["Goals against", played.reduce((s, x) => s + x.ag, 0)],
            ]}
          />
          <Grid>
            <Card title="Record across stored matches">
              <TeamRecord id={id} />
            </Card>
            <Card title="Squad">
              <Table
                head={["Player", "Position"]}
                rows={d.players
                  .filter((p) => p.current_team_id === id)
                  .map((p) => [
                    <Link className="underline" to="/players/$id" params={{ id: p.id }}>
                      {p.name}
                    </Link>,
                    p.position ?? "–",
                  ])}
              />
            </Card>
          </Grid>
          <Card title="Match history">
            <Table
              head={["Match", "Score"]}
              rows={played.map((x) => [
                matchLink(x.m),
                `${x.m.result?.home_score}-${x.m.result?.away_score}`,
              ])}
            />
          </Card>
        </>
      );
    }}
  </Page>
);

export const PlayerProfile = ({ id }: { id: string }) => (
  <Page title="Player profile">
    {(d) => {
      const p = d.players.find((x) => x.id === id);
      if (!p)
        return (
          <Empty>
            Player not found.{" "}
            <Link to="/players" className="underline">
              All players
            </Link>
          </Empty>
        );
      return (
        <>
          <h2 className="font-display text-2xl">{p.name}</h2>
          <Stats
            items={[
              ["Position", p.position ?? "–"],
              ["Shirt number", p.jersey_number ?? "–"],
              ["Nationality", p.nationality ?? "–"],
              ["Team", d.teams.find((t) => t.id === p.current_team_id)?.name ?? "–"],
            ]}
          />
          <Card title="Performance">
            <PlayerRecords id={id} matches={d.matches} />
          </Card>
        </>
      );
    }}
  </Page>
);

export const Verification = () => {
  const [id, setId] = useState("");
  return (
    <Page title="Verification centre">
      {(d) => {
        const list = d.matches.filter((m) => m.prediction),
          m = list.find((x) => x.id === id) ?? list[0],
          p = m?.prediction;
        if (!m || !p) return <Empty>No predictions to check yet.</Empty>;
        const probs = [p.probability_home, p.probability_draw, p.probability_away];
        const complete = probs.every((x) => x != null),
          sum = probs.reduce<number>((s, x) => s + Number(x ?? 0), 0);
        const s = score(d.matches),
          ci = s.accuracy == null ? null : wilson(s.accuracy, s.n);
        const checks: [string, boolean][] = [
          ["All three probabilities present", complete],
          [
            "Each probability is between 0 and 1",
            complete && probs.every((x) => Number(x) >= 0 && Number(x) <= 1),
          ],
          ["Probabilities sum to 1", complete && Math.abs(sum - 1) < 0.001],
          [
            "Expected goals are not negative",
            p.predicted_home_goals != null &&
              p.predicted_away_goals != null &&
              p.predicted_home_goals >= 0 &&
              p.predicted_away_goals >= 0,
          ],
          ["Generated before kickoff", p.generated_at < m.kickoff_at],
        ];
        return (
          <>
            <select
              className={`${input} max-w-full`}
              aria-label="Match"
              value={m.id}
              onChange={(e) => setId(e.target.value)}
            >
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {title(x)}, {day(x.kickoff_at)}
                </option>
              ))}
            </select>
            <Card title="Mathematical checks">
              <Table
                head={["Check", "Result"]}
                rows={checks.map(([k, ok]) => [
                  k,
                  <b className={ok ? "text-primary" : "text-destructive"}>
                    {ok ? "Pass" : "Fail"}
                  </b>,
                ])}
              />
            </Card>
            <Card title="Accuracy confidence interval">
              {ci ? (
                <p>
                  {pct(s.accuracy)} from {s.n} matches. 95% Wilson interval: {pct(ci[0])} to{" "}
                  {pct(ci[1])}.
                </p>
              ) : (
                <p>No finished matches with predictions yet.</p>
              )}
            </Card>
            <Card title="Verification records">
              <Table
                head={["Outcome", "Correct", "Metrics"]}
                rows={d.verification_records.map((v) => [
                  v.observed_outcome ?? "–",
                  v.is_correct == null ? "–" : v.is_correct ? "Yes" : "No",
                  json(v.metrics),
                ])}
              />
            </Card>
          </>
        );
      }}
    </Page>
  );
};

type QuantumResult = {
  event?: string;
  classical_mc?: number;
  quantum?: { estimate: number; state_prep_depth: number; execution_ms: number };
  verification?: { status: string; exact?: number; absolute_error?: number };
};
const percent = (x?: number) => (x == null ? "–" : `${(x * 100).toFixed(2)}%`);

export const Quantum = () => (
  <Page title="Quantum lab">
    {(d) => (
      <>
        <p className="text-muted-foreground">
          Research experiments run with Qiskit Aer, a software simulator. No quantum hardware is
          used, no speed advantage is shown, and these figures do not change any prediction.
        </p>
        <QuantumRun />
        <Card title="Experiments and benchmarks">
          <div className="overflow-x-auto">
            <Table
              head={[
                "Experiment",
                "Algorithm",
                "Backend",
                "Status",
                "Exact",
                "Classical",
                "Quantum",
                "Error",
                "Qubits",
                "Depth",
                "Time",
                "Verification",
                "Run at",
              ]}
              rows={[...d.quantum_experiments]
                .sort((a, b) => b.created_at.localeCompare(a.created_at))
                .map((q) => {
                  const r = (q.result_summary ?? {}) as QuantumResult;
                  return [
                    q.name,
                    q.algorithm.replaceAll("_", " "),
                    q.backend === "aer_simulator" ? "Aer simulator" : (q.backend ?? "–"),
                    q.status,
                    percent(r.verification?.exact),
                    percent(r.classical_mc),
                    percent(r.quantum?.estimate),
                    percent(r.verification?.absolute_error),
                    q.qubit_count ?? "–",
                    r.quantum?.state_prep_depth ?? "–",
                    r.quantum ? `${r.quantum.execution_ms} ms` : "–",
                    r.verification?.status ?? "–",
                    new Date(q.created_at).toLocaleString(),
                  ];
                })}
              empty="No experiments recorded yet."
            />
          </div>
        </Card>
      </>
    )}
  </Page>
);

export const Performance = () => (
  <Page title="Performance">
    {(d) => {
      const s = score(d.matches);
      const bins = [
        [0, 0.4],
        [0.4, 0.5],
        [0.5, 0.6],
        [0.6, 0.7],
        [0.7, 1.01],
      ] as const;
      return (
        <>
          <Stats
            items={[
              ["Scored matches", s.n],
              ["Accuracy", pct(s.accuracy)],
              ["Brier score (0 is best, 2 worst)", s.brier?.toFixed(3) ?? "–"],
            ]}
          />
          <Card title="Calibration of the favoured outcome">
            <Table
              head={["Stated probability", "Matches", "Average stated", "Actually happened"]}
              rows={bins.flatMap(([lo, hi]) => {
                const r = s.rows.filter((x) => x.conf >= lo && x.conf < hi);
                return r.length
                  ? [
                      [
                        `${lo * 100}–${Math.min(hi, 1) * 100}%`,
                        r.length,
                        pct(r.reduce((t, x) => t + x.conf, 0) / r.length),
                        pct(r.filter((x) => x.hit).length / r.length),
                      ],
                    ]
                  : [];
              })}
            />
          </Card>
          <Card title="Predictions and results">
            <Table
              head={["Match", "Score", "Confidence", "Outcome", "Brier"]}
              rows={s.rows.map((r) => [
                matchLink(r.m),
                `${r.m.result?.home_score}-${r.m.result?.away_score}`,
                pct(r.conf),
                r.hit ? "Correct" : "Missed",
                r.brier.toFixed(3),
              ])}
            />
          </Card>
          <ModelBacktest />
          <Calibration />
          <Fits />
          <Card title="Recorded model metrics">
            <Table
              head={["Metric", "Value", "Samples"]}
              rows={d.model_performance.map((x) => [
                x.metric_name,
                x.metric_value,
                x.sample_count ?? "–",
              ])}
            />
          </Card>
        </>
      );
    }}
  </Page>
);

export const About = () => (
  <>
    <h1 className="font-display text-4xl font-bold">About</h1>
    <Grid>
      <Card title="The platform">
        Football fixtures, match predictions and the record of how those predictions turned out, in
        one place. No account is needed.
      </Card>
      <Card title="Methodology">
        Home, draw and away probabilities come from stored predictions. Goal totals and scorelines
        use an independent Poisson model. Only predictions issued before kickoff are scored.
      </Card>
      <Card title="Current limits">
        Quantum experiments are simulator research only, and the prediction model has not yet shown
        skill. When the database has no fixtures, the pages show labelled demo data.
      </Card>
      <Card title="Measuring quality">
        Accuracy counts how often the favoured outcome happened. The Brier score also penalises
        confident misses. Calibration compares stated probability with observed frequency.
      </Card>
    </Grid>
  </>
);
