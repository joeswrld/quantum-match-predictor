import { usePickResults } from "./pick-results";
import { isStrong, isStrong05, usePublished } from "./published-data";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import {
  Activity,
  Atom,
  BarChart3,
  CalendarDays,
  Dices,
  Info,
  LayoutDashboard,
  List,
  ShieldCheck,
  Shirt,
  User,
  History,
  CalendarClock,
  Star,
} from "lucide-react";
import { scoreOf, useLive, useData, type Data, type Match } from "./data";
import { pct } from "./math";

const nav = [
  ["/", "Dashboard", LayoutDashboard],
  ["/strong-picks", "Strong picks", Star],
  ["/yesterday", "Yesterday", History],
  ["/today", "Today", CalendarDays],
  ["/tomorrow", "Tomorrow", CalendarClock],
  ["/matches", "All matches", List],
  ["/teams", "Teams", Shirt],
  ["/players", "Players", User],
  ["/simulation", "Simulation", Dices],
  ["/verification", "Verification", ShieldCheck],
  ["/quantum", "Quantum Lab", Atom],
  ["/performance", "Performance", BarChart3],
  ["/about", "About", Info],
] as const;

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen lg:pl-56">
      <aside className="sticky top-0 z-10 border-b bg-card lg:fixed lg:inset-y-0 lg:left-0 lg:w-56 lg:border-r lg:border-b-0">
        <Link to="/" className="flex items-center gap-2 p-4 font-display text-xl font-bold">
          <Activity className="text-primary" />
          Quantum Match
        </Link>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-2 pb-2 lg:flex-col">
          {nav.map(([to, label, Icon]) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: to === "/" }}
              activeProps={{ className: "bg-primary text-primary-foreground" }}
              inactiveProps={{ className: "text-muted-foreground hover:bg-accent" }}
              className="flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium"
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">{children}</main>
    </div>
  );
}

export function Page({ title, children }: { title: string; children: (d: Data) => ReactNode }) {
  const { data, error, refetch } = useData();
  return (
    <>
      <h1 className="font-display text-4xl font-bold">{title}</h1>
      {error ? (
        <Empty>
          Could not load data: {error.message}{" "}
          <button className="underline" onClick={() => refetch()}>
            Try again
          </button>
        </Empty>
      ) : !data ? (
        <div role="status" aria-label="Loading" className="h-48 animate-pulse rounded-lg bg-card" />
      ) : (
        <>
          {data.isDemo && (
            <p className="rounded-md border border-primary/50 bg-primary/10 p-3 text-sm">
              <b>Demo data.</b> No real fixtures are stored yet. Teams, results and probabilities
              shown here are invented and are not real predictions.
            </p>
          )}
          {!data.isDemo && data.updatedAt && (
            <p className="text-xs text-muted-foreground">
              Source: {[...new Set(data.fixtures.map((f) => f.data_source))].join(", ")}. Last
              updated {new Date(data.updatedAt).toLocaleString()}.
            </p>
          )}
          {children(data)}
        </>
      )}
    </>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
    {children}
  </div>
);
export const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="min-w-0 rounded-lg border bg-card p-4">
    <h2 className="mb-3 font-display text-xl font-semibold">{title}</h2>
    {children}
  </section>
);
export const Grid = ({ children }: { children: ReactNode }) => (
  <div className="grid gap-4 md:grid-cols-2">{children}</div>
);
export const Stats = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4">
    {items.map(([k, v]) => (
      <div key={k} className="bg-card p-4">
        <dt className="text-sm text-muted-foreground">{k}</dt>
        <dd className="font-display text-3xl font-bold tabular-nums">{v}</dd>
      </div>
    ))}
  </dl>
);
export const Bar = ({ label, value }: { label: string; value: number | null | undefined }) => (
  <div className="mb-2 text-sm">
    <div className="flex justify-between">
      <span>{label}</span>
      <span className="tabular-nums">{pct(value)}</span>
    </div>
    <div className="h-2 rounded bg-muted">
      <div className="h-2 rounded bg-primary" style={{ width: `${Number(value ?? 0) * 100}%` }} />
    </div>
  </div>
);

export function Table({
  head,
  rows,
  empty = "No records yet.",
}: {
  head: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} className="p-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t">
              {r.map((c, j) => (
                <td key={j} className="p-2">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Matches({ list }: { list: Match[] }) {
  const [limit, setLimit] = useState(100);
  const { data: live } = useLive();
  const published = usePublished();
  const results = usePickResults();
  if (!list.length) return <Empty>No matches for this selection.</Empty>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {list.slice(0, limit).map((m) => {
        const score = scoreOf(m, live?.get(m.id));
        const p = published.get(m.id);
        return (
          <Link
            key={m.id}
            to="/matches/$id"
            params={{ id: m.id }}
            className="rounded-lg border bg-card p-4 hover:border-primary"
          >
            <div className="mb-2 flex justify-between text-xs text-muted-foreground">
              <span>
                {m.competition}
                {m.is_demo && " (demo)"}
              </span>
              {score.playing && <b className="text-primary">LIVE</b>}
              <time>
                {new Date(m.kickoff_at).toLocaleString([], {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </time>
            </div>
            {(
              [
                [m.home, score.home],
                [m.away, score.away],
              ] as const
            ).map(([t, s], i) => (
              <div key={i} className="flex justify-between font-display text-xl font-semibold">
                <span>{t?.name ?? "Unknown team"}</span>
                <span>{s ?? ""}</span>
              </div>
            ))}
            {p && (
              <div className="mt-2 grid grid-cols-2 gap-1 text-xs tabular-nums">
                {p.over05_probability != null && (
                  <span className="col-span-2">Over 0.5: {pct(p.over05_probability)}</span>
                )}
                <span>Over 1.5: {pct(p.over_probability)}</span>
                <span>Under 1.5: {pct(p.under_probability)}</span>
                {p.btts_yes_probability != null && (
                  <>
                    <span>BTTS Yes: {pct(p.btts_yes_probability)}</span>
                    <span>BTTS No: {pct(1 - p.btts_yes_probability)}</span>
                  </>
                )}
                <span>Odd: {pct(p.odd_probability)}</span>
                <span>Even: {pct(p.even_probability)}</span>
                <span>Expected goals: {Number(p.expected_total).toFixed(2)}</span>
                <span>Check: {p.verification_status}</span>
                <strong className="col-span-2">
                  {[isStrong05(p) && "Over 0.5", isStrong(p) && "Over 1.5"].filter(Boolean).length
                    ? `Strong pick: ${[isStrong05(p) && "Over 0.5", isStrong(p) && "Over 1.5"].filter(Boolean).join(" and ")}`
                    : "No pick"}
                </strong>
              </div>
            )}
            {results
              .filter((r) => r.fixture_id === m.id)
              .map((r) => (
                <p key={r.market} className="text-xs font-semibold">
                  {r.won ? "✅ Won" : "❌ Lost"}: strong pick {r.market}
                </p>
              ))}
            {m.prediction ? (
              <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
                {(
                  [
                    ["Home", m.prediction.probability_home],
                    ["Draw", m.prediction.probability_draw],
                    ["Away", m.prediction.probability_away],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="rounded bg-muted p-1">
                    {k} {pct(v)}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">No pre-match prediction</p>
            )}
          </Link>
        );
      })}
      {list.length > limit && (
        <button className="rounded-lg border p-4 text-sm" onClick={() => setLimit(limit + 100)}>
          Show more ({list.length - limit} left)
        </button>
      )}
    </div>
  );
}
