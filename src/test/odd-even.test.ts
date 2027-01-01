import { describe, expect, it } from "vitest";
import { oddEven } from "../app/odd-even";

describe("odd or even simulation", () => {
  it("is repeatable and adds up to 1", () => {
    const a = oddEven(1.4, 1.1, "x");
    expect(oddEven(1.4, 1.1, "x")).toEqual(a);
    expect(a.odd + a.even).toBeCloseTo(1);
  });
  it("calls a goalless certainty even", () => {
    expect(oddEven(0, 0, "x").pick).toBe("Even");
  });
});
