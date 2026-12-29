import { describe, expect, it } from "vitest";
import { num, status, uniq, valid } from "../../supabase/functions/ingest-football/map";

describe("ingestion mapping", () => {
  it("never turns a missing statistic into zero", () => {
    expect([num(null), num(""), num("x"), num("55%"), num(0)]).toEqual([null, null, null, 55, 0]);
  });
  it("maps provider statuses", () => {
    expect(["FT", "NS", "PST", "1H"].map(status)).toEqual([
      "finished",
      "scheduled",
      "postponed",
      "live",
    ]);
  });
  it("rejects bad fixtures and removes duplicates", () => {
    const f = {
      fixture: { id: 1, date: "2026-12-29T15:00:00Z" },
      teams: { home: { id: 1 }, away: { id: 2 } },
    };
    expect(valid(f)).toBe(true);
    expect(valid({ ...f, fixture: { id: 1, date: "no" } })).toBe(false);
    expect(valid({ ...f, teams: { home: { id: 1 }, away: {} } })).toBe(false);
    expect(uniq([f, f], (x) => String(x.fixture.id))).toHaveLength(1);
  });
});
