import { TrackRecord } from "./pick-results";
import type { Match } from "./data";
import { isStrong, isStrong05, usePublished, type Published } from "./published-data";
import { Matches, Page } from "./ui";

type Market = {
  title: string;
  strong: (p: Published) => boolean;
  value: (p: Published) => number;
};
const MARKETS: Market[] = [
  {
    title: "Over 0.5 goals (95% or more)",
    strong: isStrong05,
    value: (p) => p.over05_probability ?? 0,
  },
  { title: "Over 1.5 goals (80% or more)", strong: isStrong, value: (p) => p.over_probability },
];

function PickList({ matches, market }: { matches: Match[]; market: Market }) {
  const published = usePublished();
  const over = (m: Match) => {
    const p = published.get(m.id);
    return p ? market.value(p) : 0;
  };
  const now = Date.now();
  const picks = matches
    .filter((m) => {
      const p = published.get(m.id);
      return p && market.strong(p) && Date.parse(m.kickoff_at) > now;
    })
    .sort((a, b) => a.kickoff_at.slice(0, 10).localeCompare(b.kickoff_at.slice(0, 10)));

  const days = new Map<string, Match[]>();
  for (const m of picks) {
    const day = new Date(m.kickoff_at).toLocaleDateString(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
    days.set(day, [...(days.get(day) ?? []), m]);
  }

  if (!picks.length) return <p>No strong pick right now.</p>;
  return (
    <>
      {[...days].map(([day, list]) => (
        <section key={day} className="space-y-2">
          <h3 className="font-display text-lg font-bold">
            {day} ({list.length})
          </h3>
          <Matches list={[...list].sort((a, b) => over(b) - over(a))} />
        </section>
      ))}
    </>
  );
}

export const StrongPicks = () => (
  <Page title="Strong picks">
    {(d) => (
      <>
        <p className="text-muted-foreground">
          Verified upcoming picks, strongest first each day. In backtests, Over 0.5 picks at this
          level won about 96 times in 100 and Over 1.5 picks about 84. Some will still lose.
        </p>
        <TrackRecord />
        {MARKETS.map((market) => (
          <section key={market.title} className="space-y-3">
            <h2 className="font-display text-xl font-bold">{market.title}</h2>
            <PickList matches={d.matches} market={market} />
          </section>
        ))}
      </>
    )}
  </Page>
);
