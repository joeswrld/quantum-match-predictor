import { describe, expect, it, vi } from "vitest";
import { createApi, each, paginate, type Run } from "../../supabase/functions/ingest-football/http";
import { liveScoreOf, resultOf, statEntries } from "../../supabase/functions/ingest-football/map";
import { fromWorld } from "../../supabase/functions/ingest-football/world";

const run = (): Run => ({ requests: 0, rows: 0, used: 0, skipped: [] });
const reply = (status: number, data: unknown = [], headers = {}) =>
  new Response(JSON.stringify({ data }), { status, headers });
const client = (send: () => Promise<Response>, limit = 100) => {
  const wait = vi.fn(async () => {});
  return { api: createApi({ key: "k", limit, fetch: send, wait }), wait };
};

describe("provider client", () => {
  it("honours retry-after on a rate limit", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(reply(429, [], { "retry-after": "7" }))
      .mockResolvedValueOnce(reply(200, [1]));
    const { api, wait } = client(send);
    expect(await api(run(), "/x")).toEqual([1]);
    expect(wait).toHaveBeenCalledWith(7000);
  });
  it("retries server and network errors three times", async () => {
    const send = vi.fn().mockRejectedValue(new Error("offline"));
    await expect(client(send).api(run(), "/x")).rejects.toThrow("network error");
    expect(send).toHaveBeenCalledTimes(3);
  });
  it("does not retry a refusal or exceed the daily budget", async () => {
    const send = vi.fn().mockResolvedValue(reply(403));
    await expect(client(send).api(run(), "/x")).rejects.toThrow("HTTP 403");
    expect(send).toHaveBeenCalledTimes(1);
    await expect(client(send, 0).api(run(), "/x")).rejects.toThrow("budget");
  });
  it("pages until a short page", async () => {
    const get = vi.fn(async (offset: number) => Array(offset ? 5 : 200).fill(0));
    await paginate(get, async () => {});
    expect(get.mock.calls.map((c) => c[0])).toEqual([0, 200]);
  });
  it("continues after one item fails", async () => {
    const r = run();
    const done: number[] = [];
    await each(r, [1, 2, 3], async (n) => {
      if (n === 2) throw new Error("bad");
      done.push(n);
    });
    expect([done, r.skipped]).toEqual([[1, 3], ["bad"]]);
  });
});

describe("historical accuracy", () => {
  it("stores scores only for finished matches, keeping real zeros", () => {
    expect(resultOf({ status: "finished", score: { home: 0, away: 2 } })).toEqual({
      home_score: 0,
      away_score: 2,
    });
    expect(resultOf({ status: "scheduled", score: { home: 0, away: 0 } })).toBeNull();
    expect(resultOf({ status: "finished", score: null })).toBeNull();
  });
  it("omits missing statistics and flags", () => {
    expect(statEntries({ shots_on: 0, rating: null, captain: false, team_id: "a" })).toEqual([
      { statistic_key: "shots_on_target", value: 0 },
    ]);
  });
});

describe("Sportmonks feed", () => {
  const fixture = (league_id: number) => ({
    id: 5,
    league_id,
    starting_at_timestamp: 1798642800,
    state: { developer_name: "FT" },
    league: { name: "Superliga", country: { name: "Denmark" } },
    participants: [
      { id: 2, name: "B", meta: { location: "away" } },
      { id: 1, name: "A", meta: { location: "home" } },
    ],
    scores: [
      { description: "1ST_HALF", score: { goals: 1, participant: "home" } },
      { description: "CURRENT", score: { goals: 2, participant: "home" } },
      { description: "CURRENT", score: { goals: 0, participant: "away" } },
    ],
  });
  it("maps teams and final score, and skips leagues already covered", () => {
    const list = fromWorld([fixture(271), fixture(8)]);
    expect(list).toHaveLength(1);
    expect([list[0]!.league, list[0]!.home.name, resultOf(list[0])]).toEqual([
      "Denmark · Superliga",
      "A",
      { home_score: 2, away_score: 0 },
    ]);
  });
});
describe("live score", () => {
  it("is kept only while a match is in play", () => {
    const m = { status: "in_progress", score: { home: 1, away: 0 } };
    expect(liveScoreOf(m)).toEqual({ live_home_score: 1, live_away_score: 0 });
    expect(resultOf(m)).toBeNull();
    expect(liveScoreOf({ ...m, status: "finished" }).live_home_score).toBeNull();
  });
});