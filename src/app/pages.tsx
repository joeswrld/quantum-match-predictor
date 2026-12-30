import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { Data, Match } from "./data";
import { pct, poisson, score, simulate, wilson } from "./math";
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
  return (
    <Page title="All matches">
      {(d) => (
        <>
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
              aria-label="League"
              value={league}
              onChange={(e) => setLeague(e.target.value)}
            >
              <option value="">All leagues</option>
              {[...new Set(d.matches.map((m) => m.competition))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <button
              className={input}
              onClick={() => {
                setQ("");
                setDate("");
                setLeague("");
              }}
            >
              Clear filters
            </button>
          </div>
          <Timeline
            key={[q, date, league].join("|")}
            oneDay={!!date}
            list={d.matches.filter(
              (m) =>
                title(m).toLowerCase().includes(q.toLowerCase()) &&
                (!date || day(m.kickoff_at) === date) &&
                (!league || m.competition === league),
            )}
          />
        </>
      )}
    </Page>
  );
};

const teamStats = (d: Data, id: string) =>
  d.statistics.filter((s) => s.team_id === id && !s.player_id);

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
      const keys = [
        ...new Set(
          [...teamStats(d, m.home_team_id), ...teamStats(d, m.away_team_id)].map(
            (s) => s.statistic_key,
          ),
        ),
      ];
      const val = (t: string, k: string) =>
        teamStats(d, t).find((s) => s.statistic_key === k)?.value ?? "–";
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
          </p>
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
          ) : (
            <Empty>Expected goals are not available for this match.</Empty>
          )}
          <Card title="Team comparison">
            <Table
              head={["Statistic", m.home?.name ?? "Home", m.away?.name ?? "Away"]}
              rows={keys.map((k) => [
                k.replaceAll("_", " "),
                val(m.home_team_id, k),
                val(m.away_team_id, k),
              ])}
              empty="No team statistics stored."
            />
          </Card>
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
                {list.map((x) => (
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
            <Card title="Statistics">
              <Table
                head={["Statistic", "Value"]}
                rows={teamStats(d, id).map((s) => [s.statistic_key.replaceAll("_", " "), s.value])}
              />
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
            <Table
              head={["Statistic", "Value", "Match"]}
              rows={d.statistics
                .filter((s) => s.player_id === id)
                .map((s) => {
                  const m = d.matches.find((x) => x.id === s.fixture_id);
                  return [
                    s.statistic_key.replaceAll("_", " "),
                    s.value,
                    m ? matchLink(m) : "Aggregate",
                  ];
                })}
            />
          </Card>
        </>
      );
    }}
  </Page>
);

export const Simulation = () => {
  const [h, setH] = useState(1.4);
  const [a, setA] = useState(1.1);
  const [n, setN] = useState(10000);
  const [out, setOut] = useState<ReturnType<typeof simulate> | null>(null);
  return (
    <Page title="Simulation centre">
      {(d) => (
        <>
          <Card title="Monte Carlo scenario">
            <p className="mb-3 text-sm text-muted-foreground">
              Runs in your browser with Poisson-distributed goals. Results reflect only the
              assumptions you enter and are not saved.
            </p>
            <div className="flex flex-wrap items-end gap-3 text-sm">
              {(
                [
                  ["Home expected goals", h, setH],
                  ["Away expected goals", a, setA],
                ] as const
              ).map(([label, v, set]) => (
                <label key={label}>
                  {label}: {v.toFixed(1)}
                  <input
                    className="block"
                    type="range"
                    min="0.1"
                    max="4"
                    step="0.1"
                    value={v}
                    onChange={(e) => {
                      set(+e.target.value);
                      setOut(null);
                    }}
                  />
                </label>
              ))}
              <label>
                Runs
                <select
                  className={`${input} block`}
                  value={n}
                  onChange={(e) => {
                    setN(+e.target.value);
                    setOut(null);
                  }}
                >
                  {[1000, 10000, 100000].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <button
                className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground"
                onClick={() => setOut(simulate(h, a, n))}
              >
                Run simulation
              </button>
            </div>
            {out && (
              <div className="mt-4">
                <Bar label="Home win" value={out.home} />
                <Bar label="Draw" value={out.draw} />
                <Bar label="Away win" value={out.away} />
                <Bar label="Over 1.5 goals" value={out.over} />
              </div>
            )}
          </Card>
          <Card title="Stored simulations">
            <Table
              head={["Engine", "Status", "Output"]}
              rows={d.simulations.map((s) => [s.engine, s.status, json(s.output)])}
            />
          </Card>
        </>
      )}
    </Page>
  );
};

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

export const Quantum = () => (
  <Page title="Quantum lab">
    {(d) => (
      <>
        <p className="text-muted-foreground">
          No quantum engine is connected. This page lists only experiments recorded in the database;
          nothing is computed or simulated here.
        </p>
        <Card title="Experiments and benchmarks">
          <Table
            head={["Name", "Algorithm", "Backend", "Qubits", "Shots", "Status", "Result"]}
            rows={d.quantum_experiments.map((q) => [
              q.name,
              q.algorithm,
              q.backend ?? "–",
              q.qubit_count ?? "–",
              q.shot_count ?? "–",
              q.status,
              json(q.result_summary),
            ])}
            empty="No experiments recorded yet."
          />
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
        The prediction engine, live data feed and quantum engine are not connected. When the
        database has no fixtures, the pages show labelled demo data.
      </Card>
      <Card title="Measuring quality">
        Accuracy counts how often the favoured outcome happened. The Brier score also penalises
        confident misses. Calibration compares stated probability with observed frequency.
      </Card>
    </Grid>
  </>
);