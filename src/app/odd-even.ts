import { DEFAULTS, rng, sampler } from "../../supabase/functions/simulate/core";

/** Simulates the match and counts odd and even total goals. Same inputs give the same figures. */
export function oddEven(lambdaHome: number, lambdaAway: number, seed: string, runs = 20_000) {
  const draw = sampler({ lambdaHome, lambdaAway }, DEFAULTS);
  const r = rng(seed);
  let odd = 0;
  for (let i = 0; i < runs; i++) {
    const [h, a] = draw(r);
    odd += (h + a) % 2;
  }
  const pOdd = odd / runs;
  return { runs, odd: pOdd, even: 1 - pOdd, pick: pOdd > 0.5 ? "Odd" : "Even" };
}
