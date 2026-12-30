// Sportmonks: the leagues returned are the ones included in the account's plan.
// Competitions already supplied by Big Balls Data are skipped to avoid duplicates.
const SKIP = new Set([2, 8, 82, 301, 384, 564, 732, 779]);

const state = (s: string) =>
  ["FT", "AET", "FT_PEN"].includes(s)
    ? "finished"
    : ["NS", "TBA"].includes(s)
      ? "scheduled"
      : s === "POSTPONED"
        ? "postponed"
        : ["CANCELLED", "ABANDONED", "AWARDED", "WO", "DELETED"].includes(s)
          ? "cancelled"
          : "live";

export const fromWorld = (list: any[]) =>
  list
    .filter((f) => !SKIP.has(f.league_id))
    .map((f) => {
      const side = (location: string) => {
        const t = f.participants?.find((p: any) => p.meta?.location === location);
        return { id: t ? `sm-${t.id}` : "", name: t?.name, logo_url: t?.image_path };
      };
      const goals = (location: string) =>
        f.scores?.find((s: any) => s.description === "CURRENT" && s.score?.participant === location)
          ?.score.goals;
      const country = f.league?.country?.name;
      return {
        id: f.id ? `sm-${f.id}` : "",
        league: [country, f.league?.name ?? `League ${f.league_id}`].filter(Boolean).join(" · "),
        league_key: `sm-${f.league_id}`,
        kickoff_utc: f.starting_at_timestamp
          ? new Date(f.starting_at_timestamp * 1000).toISOString()
          : "",
        status: state(f.state?.developer_name ?? ""),
        home: side("home"),
        away: side("away"),
        score: { home: goals("home"), away: goals("away") },
      };
    });