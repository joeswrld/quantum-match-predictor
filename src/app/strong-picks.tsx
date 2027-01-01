import type { Match } from "./data";
import { isStrong, usePublished } from "./published-data";
import { Matches, Page } from "./ui";

function PickList({ matches }: { matches: Match[] }) {
  const published = usePublished();
  const over = (m: Match) => published.get(m.id)?.over_probability ?? 0;
  const now = Date.now();
  const picks = matches
    .filter((m) => {
      const p = published.get(m.id);
      return p && isStrong(p) && Date.parse(m.kickoff_at) > now;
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
          <h2 className="font-display text-lg font-bold">
            {day} ({list.length})
          </h2>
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
          Upcoming matches with a verified Over 1.5 probability of 80% or more, strongest first each
          day. In backtests, picks at this level won about 84 times in 100, so some will lose.
        </p>
        <PickList matches={d.matches} />
      </>
    )}
  </Page>
);
