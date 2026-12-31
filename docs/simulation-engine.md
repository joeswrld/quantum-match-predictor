# Day 4: simulation engine

Code: `supabase/functions/simulate/` (shared by the edge function, the browser and the tests).

## Goal models
Inputs are the Day 3 expected goals, which already include home advantage and attack and defence strength.
- **Independent Poisson**: home and away goals drawn separately.
- **Correlated (bivariate) Poisson**: `H = X + C`, `A = Y + C`, with shared rate `covariance`; means are unchanged.
- **Dixon-Coles** (default, rho -0.08 as in Day 3): independent draws accepted with probability tau / max tau.
Goals are not truncated when sampled; the storage grid keeps 0 to 63 per side. Expected goals are limited to 0 to 20.

## Markets
Counted from the score grid: 1X2, double chance, over/under 0.5 to 5.5, both teams to score, correct score,
team goals, Asian handicap (quarter lines split in two), expected goals. First half uses binomial thinning with
the share of stored goal events at minute 45 or earlier (needs 200 events). Knockout (opt-in, browser only):
extra time at a third of the rate, then a shootout with 75% conversion for both sides.

## Uncertainty and stopping
95% Wilson intervals and binomial standard errors. Batches of 2,000. A run stops once at least 10,000
simulations are done, the widest headline half-width is 0.5 points or less, and the last batch moved no headline
estimate by more than 0.25 points; the cap is 100,000. Batch-to-batch chi-square flags unstable sampling.
Intervals describe sampling noise only, not model error.

## Reproducibility
Each batch has its own sfc32 streams seeded from `seed|batch`, so parallelism and resume give identical grids.
Server seed: `fixture_id:prediction_id`. One stored run per engine version, fixture and prediction.

## Independent verification (`verify.ts`)
Uses the goal-margin (Skellam) and total-goal series, not the score grid, with the Dixon-Coles shift applied to
four cells. A simulated market more than 3.5 standard errors away warns; more than 5 fails. Also checked:
expected goals recomputed from the stored Day 3 inputs, sums and complements, batch re-aggregation, replay of
batch 0, interval containment and width, and agreement with the stored Day 3 probabilities.

## Agents
scoreline → goals, probability → statistics → verification; scenario runs alongside; anomaly then consensus.
Independent agents run concurrently on one thread (timeouts and cancellation act between batches). Each reads
copies of declared dependencies only. One retry, per-agent timeout, dependants of a failed agent are skipped.
Anomaly thresholds: expected goals outside 0.25 to 3.5, completeness below 50%, batch or goal-fit z above 4;
one side above 85% and a scenario swing above 20 points are informational.

## Scenarios
12 hypothetical variations with fixed multipliers or match events (see `SCENARIOS`). No likelihood is assigned.
They use independent Poisson with a shared seed, and impact is measured against that same baseline.

## Operation
- Schema: `docs/sql/simulation_lab.sql`; schedule: `docs/sql/simulation_schedule.sql` (both applied).
- Cron `football-simulate` runs every 10 minutes, 3 fixtures per call, soonest kickoff first, next 7 days.
- A public POST `{fixtureId}` runs one stored prediction once; the caller cannot supply numbers or seeds.
- Scaling later: `runSimulation` accepts an `execute(batchIndices)` function, so batches can move to
  dedicated workers; `simulation_runs.run_key` already makes a queue idempotent.
