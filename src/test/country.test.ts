import { describe, expect, it } from "vitest";
import { fromWorld } from "../../supabase/functions/ingest-football/world";
import { countryOf } from "@/app/data";

describe("league country", () => {
  it("reads the country from a Sportmonks league", () => {
    const [m] = fromWorld([
      { id: 1, league_id: 271, league: { name: "Superliga", country: { name: "Denmark" } } },
    ]);
    expect(countryOf(m!.league)).toBe("Denmark");
    expect(countryOf("EPL")).toBe("England");
  });
});