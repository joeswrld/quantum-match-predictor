-- Applied through the Supabase API (record copy). Additive only: no data is removed.
alter table public.players add column if not exists stats_fetched_at timestamptz;
update public.ingestion_logs set status = 'failed' where status = 'running';
create unique index if not exists ingestion_one_running on public.ingestion_logs (job) where status = 'running';
create index if not exists statistics_player on public.statistics (player_id) where player_id is not null;
create index if not exists fixtures_kickoff_status on public.fixtures (status, kickoff_at);

-- completed matches for backtesting: conflicting duplicates excluded, identical ones counted once
create or replace view public.historical_matches with (security_invoker = true) as
  with played as (
    select f.id, f.competition, f.season, f.kickoff_at, f.home_team_id, f.away_team_id,
      r.home_score, r.away_score, f.data_source
    from public.fixtures f join public.match_results r on r.fixture_id = f.id
    where f.status = 'finished' and not f.is_demo)
  select distinct on (home_team_id, away_team_id, kickoff_at) * from played p
  where not exists (select 1 from played q where q.home_team_id = p.home_team_id
    and q.away_team_id = p.away_team_id and q.kickoff_at = p.kickoff_at
    and (q.home_score, q.away_score) <> (p.home_score, p.away_score))
  order by home_team_id, away_team_id, kickoff_at, id;

create or replace view public.team_performance with (security_invoker = true) as
  select team_id, count(*) as played,
    count(*) filter (where scored > conceded) as wins, count(*) filter (where scored = conceded) as draws,
    count(*) filter (where scored < conceded) as losses, sum(scored) as goals_for, sum(conceded) as goals_against,
    round(avg(scored), 2) as goals_for_per_match, round(avg(conceded), 2) as goals_against_per_match
  from (select home_team_id as team_id, home_score as scored, away_score as conceded from public.historical_matches
    union all select away_team_id, away_score, home_score from public.historical_matches) t
  group by team_id;

create or replace view public.data_completeness with (security_invoker = true) as
  select f.competition, count(*) as finished, count(r.id) as with_score,
    count(*) filter (where exists (select 1 from public.statistics s where s.fixture_id = f.id and s.player_id is null)) as with_team_stats,
    count(*) filter (where exists (select 1 from public.lineups l where l.fixture_id = f.id)) as with_lineups
  from public.fixtures f left join public.match_results r on r.fixture_id = f.id
  where f.status = 'finished' group by f.competition;

grant select on public.historical_matches, public.team_performance to anon, authenticated, service_role;
revoke all on public.data_completeness from anon, authenticated;

-- fetch lineups for matches processed before lineups were supported
update public.fixtures set details_fetched_at = null where details_fetched_at is not null;

select cron.schedule('football-players', '45 * * * *', format($q$
  select net.http_post(url := 'https://aqswlbppkwvghtlxktka.supabase.co/functions/v1/ingest-football?job=players',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ingest_cron_secret')),
    timeout_milliseconds := 150000) $q$));

-- fixtures for further leagues from Sportmonks (limited to the leagues in the plan)
select cron.schedule('football-world', '20 */3 * * *', format($q$
  select net.http_post(url := 'https://aqswlbppkwvghtlxktka.supabase.co/functions/v1/ingest-football?job=world',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ingest_cron_secret')),
    timeout_milliseconds := 150000) $q$));