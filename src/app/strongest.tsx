import type { Match } from "./data";
import { pct } from "./math";
import { isStrong, usePublished } from "./published-data";
import { Card, Matches } from "./ui";

/** The upcoming match with the highest verified Over 1.5 probability of 80% or more. */
export function StrongestPick({ matches }: { matches: Match[] }) {
  const published = usePublished();
  const over = (m: Match) => published.get(m.id)?.over_probability ?? 0;
  const now = Date.now();
  const [best] = matches
    .filter((m) => {
      const p = published.get(m.id);
      return p && isStrong(p) && Date.parse(m.kickoff_at) > now;
    })
    .sort((a, b) => over(b) - over(a));
  return (
    <Card title="Strongest pick">
      {best ? (
        <>
          <p className="font-semibold">Over 1.5 goals: {pct(over(best))}</p>
          <Matches list={[best]} />
          <p className="text-sm text-muted-foreground">
            In backtests, picks at 80% or more won about 84 times in 100. It can still lose.
          </p>
        </>
      ) : (
        <p>No strong pick right now.</p>
      )}
    </Card>
  );
}
