-- run availability ingestion every 6 hours, reusing the stored authorisation of the existing job
select cron.schedule('football-availability', '30 */6 * * *',
  (select replace(command, 'ingest-football?job=world', 'ingest-availability') from cron.job where jobname = 'football-world'));

create table public.agent_execution_logs (
  id uuid primary key default gen_random_uuid(),
  prediction_id uuid not null references public.odd_even_predictions(id) on delete cascade,
  agent text not null,
  version text not null default '1',
  status text not null check (status in ('completed','unavailable','failed')),
  output jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (prediction_id, agent)
);
alter table public.agent_execution_logs enable row level security;
revoke all on public.agent_execution_logs from anon, authenticated;
grant select on public.agent_execution_logs to anon, authenticated;
create policy "read logs" on public.agent_execution_logs for select to anon, authenticated using (true);

-- team, player, tactical, quantum and decision agents: each reports what the data supports
create function public.run_agents() returns trigger
language plpgsql security definer set search_path = public as $$
declare f public.fixtures; h jsonb; a jsonb; absent int; q int; out jsonb; name text;
begin
  select * into f from fixtures where id = new.fixture_id;
  foreach name in array array['team','player','tactical','quantum','decision'] loop
    begin
      out := null;
      if name = 'team' then
        h := team_intelligence(f.home_team_id, new.created_at);
        a := team_intelligence(f.away_team_id, new.created_at);
        out := jsonb_build_object('home', h, 'away', a);
      elsif name = 'player' then
        select count(*) into absent from player_availability where fixture_id = f.id;
        if absent > 0 then out := jsonb_build_object('absent_players', absent,
          'home', player_intelligence(f.home_team_id, f.id, new.created_at),
          'away', player_intelligence(f.away_team_id, f.id, new.created_at)); end if;
      elsif name = 'quantum' then
        select count(*) into q from quantum_experiments where configuration->>'fixture_id' = f.id::text;
        if q > 0 then out := jsonb_build_object('experiments', q, 'changes_prediction', false); end if;
      elsif name = 'decision' then
        out := jsonb_build_object('gate', new.verification_status, 'publish', new.verification_status <> 'REJECT');
      end if; -- tactical: no formation analysis exists, so it stays unavailable
      insert into agent_execution_logs (prediction_id, agent, status, output)
      values (new.id, name, case when out is null then 'unavailable' else 'completed' end, coalesce(out, '{}'));
    exception when others then
      insert into agent_execution_logs (prediction_id, agent, status, output)
      values (new.id, name, 'failed', jsonb_build_object('error', sqlerrm));
    end;
  end loop;
  return new;
end $$;
revoke execute on function public.run_agents() from public, anon, authenticated;
create trigger run_agents after insert on public.odd_even_predictions
  for each row execute function public.run_agents();
