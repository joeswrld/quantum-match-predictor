-- the queue looked 7 days ahead while predictions are made 14 days ahead
do $$ begin execute replace(pg_get_functiondef('public.simulation_queue'::regproc), '7 days', '14 days'); end $$;

-- keep old runs, but free their key so upcoming matches are simulated again with odd/even
update public.simulation_runs r set run_key = r.run_key || '|pre-odd-even'
from public.fixtures f, public.simulation_results s
where f.id = r.fixture_id and s.run_id = r.id and f.kickoff_at > now()
  and r.run_key not like '%|pre-odd-even' and not (s.monte_carlo ? 'total_odd');

-- newest pre-kickoff prediction per finished match; odd is the exact Dixon-Coles value, rho -0.08
create view public.model_calibration with (security_invoker = true) as
with latest as (
  select distinct on (m.fixture_id, m.model_version, m.is_backtest) m.*, r.home_score + r.away_score as goals
  from public.match_predictions m
  join public.fixtures f on f.id = m.fixture_id
  join public.match_results r on r.fixture_id = m.fixture_id
  where m.as_of <= f.kickoff_at
  order by m.fixture_id, m.model_version, m.is_backtest, m.id desc
), scored as (
  select model_version, is_backtest, v.market, least(greatest(v.p, 1e-9), 1 - 1e-9) as p, v.y
  from latest l cross join lateral (values
    ('Over 1.5', l.p_over15_dc::float8, (l.goals >= 2)::int),
    ('Odd goals', (1 - exp(-2 * (l.lambda_home + l.lambda_away)::float8)) / 2
       - 0.16 * l.lambda_home * l.lambda_away * exp(-(l.lambda_home + l.lambda_away)::float8), l.goals % 2)
  ) v(market, p, y)
)
select market, model_version, is_backtest, count(*) as matches,
  avg(((p >= 0.5)::int = y)::int) as accuracy, avg(p) as mean_probability, avg(y) as actual_rate,
  avg(power(p - y, 2)) as brier, avg(-(y * ln(p) + (1 - y) * ln(1 - p))) as log_loss
from scored group by 1, 2, 3;
grant select on public.model_calibration to anon, authenticated;
