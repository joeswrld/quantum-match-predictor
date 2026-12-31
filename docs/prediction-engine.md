# Day 3 prediction engine

The model runs inside Postgres. `generate_predictions` is scheduled by the `football-predict`
cron job every 6 hours and writes to `match_predictions` (append-only, public read).

- Model `poisson-v2`: recency-weighted, opponent-adjusted home and away strengths, damped,
  feeding Poisson expected goals. Dixon-Coles is stored for comparison.
- Backtest and live scores: view `evaluation_rows`, shown on the Performance page.
- The model has not beaten a plain league average on unseen matches.

## SQL source

The migrations (`day3_*`) are stored in the Supabase project but not yet in this repo.
Fetch them with:

    supabase link --project-ref aqswlbppkwvghtlxktka
    supabase migration fetch

## Limitations

No xG or xA data, patchy shot and player coverage, and no availability records, so the
missing-player adjustment has never applied.
