import { describe, expect, it } from "vitest";
import { byConflict, num, status, uniq, valid } from "../../supabase/functions/ingest-football/map";

describe("ingestion mapping", () => {
  it("never turns a missing statistic into zero", () => {
    expect([num(null), num(""), num("x"), num("55%"), num(0)]).toEqual([null, null, null, 55, 0]);
  });
  it("normalises the live status", () => {
    expect(["in_progress", "finished"].map(status)).toEqual(["live", "finished"]);
  });
  it("rejects bad matches and removes duplicates", () => {
    const m = {
      id: "a",
      kickoff_utc: "2026-12-29T15:00:00Z",
      home: { id: "h" },
      away: { id: "w" },
    };
    expect(valid(m)).toBe(true);
    expect(valid({ ...m, kickoff_utc: "no" })).toBe(false);
    expect(valid({ ...m, away: {} })).toBe(false);
    expect(uniq([m, m], (x) => x.id)).toHaveLength(1);
  });
});

describe("upsert rows", () => {
  it("keeps one row per conflict key, the last one", () => {
    const rows = [
      { player_id: "p", statistic_key: "shots", value: 1 },
      { player_id: "p", statistic_key: "shots", value: 2 },
      { player_id: "p", statistic_key: "goals", value: 0 },
    ];
    expect(byConflict(rows, "player_id,statistic_key").map((r) => r.value)).toEqual([2, 0]);
  });
});
