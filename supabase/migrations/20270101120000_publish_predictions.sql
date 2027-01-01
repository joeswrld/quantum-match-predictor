create table public.odd_even_predictions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null unique references public.simulation_runs(id) on delete cascade,
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  model_version text not null,
  expected_total numeric not null,
  over_probability numeric not null,
  under_probability numeric not null,
  odd_probability numeric not null,
  even_probability numeric not null,
  odd_count integer not null,
  even_count integer not null,
  odd_interval jsonb,
  even_interval jsonb,
  verification_status text not null check (verification_status in ('PASS','CAUTION','REJECT')),
  checks jsonb not null,
  created_at timestamptz not null default now()
);
create index on public.odd_even_predictions (fixture_id, created_at desc);
alter table public.odd_even_predictions enable row level security;
grant select on public.odd_even_predictions to anon, authenticated;
create policy "read approved" on public.odd_even_predictions for select to anon, authenticated
  using (verification_status <> 'REJECT');

-- Independent check: exact Dixon-Coles values, computed here and not by the simulator.
create function public.publish_prediction() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r public.simulation_runs; lh float8; la float8; rho float8; l float8; n int;
  odd float8; even float8; ov float8; un float8; tol float8; checks jsonb; gate text;
begin
  select * into r from simulation_runs where id = new.run_id;
  odd := (new.monte_carlo->>'total_odd')::float8;
  if r.fixture_id is null or odd is null
     or not exists (select 1 from fixtures where id = r.fixture_id and kickoff_at > now()) then
    return new;
  end if;
  even := (new.monte_carlo->>'total_even')::float8;
  ov := (new.monte_carlo->>'over_1_5')::float8;
  un := (new.monte_carlo->>'under_1_5')::float8;
  lh := r.expected_home; la := r.expected_away; l := lh + la; n := r.iterations;
  rho := case r.config->>'model' when 'dixon-coles' then (r.config->>'rho')::float8
              when 'independent' then 0 end;
  tol := 5 * sqrt(0.25 / n);
  checks := jsonb_build_object(
    'odd_even_sum', abs(odd + even - 1) < 1e-6,
    'over_under_sum', abs(ov + un - 1) < 1e-6,
    'odd_matches_exact', abs(odd - ((1 - exp(-2*l)) / 2 + 2*lh*la*rho*exp(-l))) <= tol,
    'under_matches_exact', abs(un - exp(-l) * (1 + l + lh*la*rho)) <= tol,
    'simulation_verified', new.verification_status = 'VERIFIED');
  gate := case
    when not ((checks->>'odd_even_sum')::bool and (checks->>'over_under_sum')::bool)
      or (checks->>'odd_matches_exact')::bool is false
      or (checks->>'under_matches_exact')::bool is false
      or new.verification_status in ('FAILED','REJECTED') then 'REJECT'
    when rho is null or new.verification_status <> 'VERIFIED' then 'CAUTION'
    else 'PASS' end;
  insert into odd_even_predictions (run_id, fixture_id, model_version, expected_total,
    over_probability, under_probability, odd_probability, even_probability, odd_count, even_count,
    odd_interval, even_interval, verification_status, checks)
  values (r.id, r.fixture_id, r.model_version, l, ov, un, odd, even, round(odd*n), n - round(odd*n),
    new.confidence_intervals->'total_odd', new.confidence_intervals->'total_even', gate, checks)
  on conflict (run_id) do nothing;
  return new;
exception when others then
  raise warning 'publish_prediction failed: %', sqlerrm;
  return new;
end $$;
revoke execute on function public.publish_prediction() from public, anon, authenticated;
create trigger publish_prediction after insert on public.simulation_results
  for each row execute function public.publish_prediction();

create view public.odd_even_outcomes with (security_invoker = true) as
select p.*, m.home_score + m.away_score as total_goals,
  case when (m.home_score + m.away_score) % 2 = 1 then 'Odd' else 'Even' end as actual_parity,
  case when m.home_score + m.away_score >= 2 then 'Over 1.5' else 'Under 1.5' end as actual_line,
  power(p.odd_probability - (m.home_score + m.away_score) % 2, 2) as odd_brier,
  power(p.over_probability - (m.home_score + m.away_score >= 2)::int, 2) as over_brier
from public.odd_even_predictions p
join public.match_results m on m.fixture_id = p.fixture_id;
grant select on public.odd_even_outcomes to anon, authenticated;
