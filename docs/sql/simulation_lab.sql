-- Day 4: simulation storage. Public read; only the service role writes.
create table public.simulation_agents (
  agent_id text primary key, name text not null, version text not null,
  role text not null, evaluation_rule text not null, updated_at timestamptz not null default now()
);
create table public.simulation_runs (
  id uuid primary key default gen_random_uuid(),
  run_key text not null unique,
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  prediction_id bigint references public.match_predictions(id) on delete cascade,
  engine_version text not null, model_version text not null, seed text not null,
  config jsonb, expected_home double precision not null check (expected_home >= 0),
  expected_away double precision not null check (expected_away >= 0),
  iterations integer not null default 0 check (iterations >= 0),
  converged boolean, checksum text, priority integer not null default 0,
  status text not null check (status in ('running','completed','failed')),
  verification_status text check (verification_status in
    ('VERIFIED','VERIFIED_WITH_WARNING','FAILED','INSUFFICIENT_DATA','INSUFFICIENT_SIMULATIONS')),
  reasons jsonb, duration_ms integer, error text,
  created_at timestamptz not null default now(), finished_at timestamptz
);
create index simulation_runs_fixture on public.simulation_runs (fixture_id, created_at desc);
create index simulation_runs_recent on public.simulation_runs (created_at desc);
create index simulation_runs_prediction on public.simulation_runs (prediction_id);
create table public.simulation_batches (
  run_id uuid not null references public.simulation_runs(id) on delete cascade,
  batch_index integer not null, iterations integer not null check (iterations > 0),
  summary jsonb not null, primary key (run_id, batch_index)
);
create table public.simulation_results (
  run_id uuid primary key references public.simulation_runs(id) on delete cascade,
  verification_status text not null,
  initial jsonb not null, monte_carlo jsonb, analytic jsonb, final jsonb,
  confidence_intervals jsonb not null, standard_errors jsonb not null,
  detail jsonb not null, -- scorelines, heatmap, handicaps, convergence history, distributions
  constraint final_only_when_verified check
    (final is null or verification_status in ('VERIFIED','VERIFIED_WITH_WARNING'))
);
create table public.agent_executions (
  run_id uuid not null references public.simulation_runs(id) on delete cascade,
  agent_id text not null references public.simulation_agents(agent_id),
  agent_version text not null,
  status text not null check (status in ('completed','failed','timeout','skipped')),
  attempts integer not null, duration_ms integer not null,
  confidence double precision check (confidence between 0 and 1),
  output jsonb, logs jsonb not null, error text,
  primary key (run_id, agent_id)
);
create index agent_executions_agent on public.agent_executions (agent_id);
create table public.match_scenarios (
  run_id uuid not null references public.simulation_runs(id) on delete cascade,
  scenario_id text not null, name text not null, parameters jsonb not null, assumption text not null,
  likelihood double precision check (likelihood between 0 and 1),
  iterations integer not null, outcomes jsonb not null, impact jsonb not null, top_scores jsonb not null,
  primary key (run_id, scenario_id)
);
create table public.verification_results (
  run_id uuid not null references public.simulation_runs(id) on delete cascade,
  check_name text not null, status text not null check (status in ('pass','warn','fail')),
  observed double precision, expected double precision, tolerance double precision, detail text,
  primary key (run_id, check_name)
);
create table public.simulation_metrics (
  run_id uuid not null references public.simulation_runs(id) on delete cascade,
  metric text not null, value double precision not null, primary key (run_id, metric)
);

do $$
declare t text;
begin
  foreach t in array array['simulation_agents','simulation_runs','simulation_batches','simulation_results',
    'agent_executions','match_scenarios','verification_results','simulation_metrics'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- all rows of a run are written in one transaction
create function public.save_simulation(p_run uuid, p jsonb) returns void
language plpgsql set search_path = '' as $$
declare st text := p->>'status';
begin
  insert into public.simulation_agents(agent_id,name,version,role,evaluation_rule)
    select agent_id,name,version,role,evaluation_rule
    from jsonb_to_recordset(p->'agents') as a(agent_id text,name text,version text,role text,evaluation_rule text)
    on conflict (agent_id) do update set name=excluded.name, version=excluded.version, role=excluded.role,
      evaluation_rule=excluded.evaluation_rule, updated_at=now();
  update public.simulation_runs set status='completed', verification_status=st, reasons=p->'reasons',
    config=p->'config', iterations=(p->>'runs')::int, converged=(p->>'converged')::boolean,
    checksum=p->>'checksum', duration_ms=(p->>'durationMs')::int, finished_at=now()
    where id=p_run and status='running';
  if not found then raise exception 'run % is not awaiting results', p_run; end if;
  insert into public.simulation_results values (p_run, st, p->'initial', nullif(p->'markets','null'),
    nullif(p->'analytic','null'), nullif(p->'final','null'), p->'intervals', p->'standardErrors',
    jsonb_build_object('scorelines',p->'scorelines','heatmap',p->'heatmap','handicaps',p->'handicaps',
      'history',p->'history','goalDistribution',p->'goalDistribution','disagreement',p->'disagreement',
      'anomalies',p->'anomalies','variance',p->'variance','firstHalf',p->'firstHalf','advanceHome',p->'advanceHome'));
  insert into public.simulation_batches
    select p_run, (b->>'index')::int, (b->>'iterations')::int, b - 'index' - 'iterations'
    from jsonb_array_elements(p->'batches') b;
  insert into public.agent_executions
    select p_run, e->>'agentId', e->>'version', e->>'status', (e->>'attempts')::int, (e->>'durationMs')::int,
      (e->>'confidence')::float8, nullif(e->'output','null'), e->'logs', e->>'error'
    from jsonb_array_elements(p->'executions') e;
  insert into public.match_scenarios
    select p_run, s->>'id', s->>'name', s->'parameters', s->>'assumption', (s->>'likelihood')::float8,
      (s->>'runs')::int, s->'outcomes', s->'impact', s->'topScores'
    from jsonb_array_elements(p->'scenarios') s;
  insert into public.verification_results
    select p_run, c->>'name', c->>'status', (c->>'observed')::float8, (c->>'expected')::float8,
      (c->>'tolerance')::float8, c->>'detail'
    from jsonb_array_elements(p->'checks') c;
  insert into public.simulation_metrics
    select p_run, k, v from (values ('iterations',(p->>'runs')::float8), ('duration_ms',(p->>'durationMs')::float8),
      ('simulations_per_second', (p->>'runs')::float8 * 1000 / greatest((p->>'durationMs')::float8, 1)),
      ('checks_failed', (select count(*) from jsonb_array_elements(p->'checks') c where c->>'status'='fail')::float8),
      ('checks_warned', (select count(*) from jsonb_array_elements(p->'checks') c where c->>'status'='warn')::float8)
    ) m(k,v);
end $$;

create function public.simulation_queue(p_engine text, p_limit int) returns table (fixture_id uuid)
language sql stable set search_path = '' as $$
  select f.id from public.fixtures f
  join lateral (select m.id from public.match_predictions m where m.fixture_id=f.id and not m.is_backtest
    and m.as_of < f.kickoff_at order by m.id desc limit 1) p on true
  where f.status='scheduled' and not f.is_demo and f.kickoff_at between now() and now() + interval '7 days'
    and not exists (select 1 from public.simulation_runs r where r.run_key = p_engine || '|' || f.id || '|' || p.id
      and (r.status='completed' or (r.status='running' and r.created_at > now() - interval '5 minutes')))
  order by f.kickoff_at limit p_limit
$$;
revoke all on function public.save_simulation(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.simulation_queue(text, int) from public, anon, authenticated;
grant execute on function public.save_simulation(uuid, jsonb) to service_role;
grant execute on function public.simulation_queue(text, int) to service_role;
