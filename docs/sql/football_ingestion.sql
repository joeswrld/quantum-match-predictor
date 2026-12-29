-- Applied to project aqswlbppkwvghtlxktka via the Supabase API (record copy, not a Lovable migration).
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.competitions (id uuid primary key default gen_random_uuid(), external_id text unique not null,
  name text not null, type text, country text, logo_url text, data_source text not null, updated_at timestamptz not null default now());
create table public.seasons (id uuid primary key default gen_random_uuid(), competition_id uuid not null references public.competitions on delete cascade,
  year int not null, start_date date, end_date date, is_current boolean, coverage jsonb, unique (competition_id, year));
alter table public.fixtures add column competition_id uuid references public.competitions, add column details_fetched_at timestamptz;
create table public.lineups (fixture_id uuid references public.fixtures on delete cascade, team_id uuid references public.teams,
  formation text, coach text, starters jsonb, substitutes jsonb, updated_at timestamptz not null default now(), primary key (fixture_id, team_id));
create table public.match_events (id bigint generated always as identity primary key, fixture_id uuid not null references public.fixtures on delete cascade,
  team_id uuid references public.teams, player_id uuid references public.players, minute int, extra int, type text, detail text);
create index on public.match_events (fixture_id);
create table public.player_availability (fixture_id uuid references public.fixtures on delete cascade, player_id uuid references public.players,
  team_id uuid references public.teams, type text, reason text, updated_at timestamptz not null default now(), primary key (fixture_id, player_id));
create table public.bookmaker_odds (fixture_id uuid references public.fixtures on delete cascade, bookmaker text, market text, selection text,
  odd numeric not null, updated_at timestamptz not null default now(), primary key (fixture_id, bookmaker, market, selection));
create unique index statistics_natural_key on public.statistics (fixture_id, team_id, player_id, statistic_key, period) nulls not distinct;

-- Operational tables: server only
create table public.ingestion_logs (id bigint generated always as identity primary key, job text not null, status text not null,
  requests int not null default 0, rows int not null default 0, message text, started_at timestamptz not null default now(), finished_at timestamptz);
create table public.backfill_queue (league_external_id int, season int, done_at timestamptz, attempts int not null default 0, error text,
  primary key (league_external_id, season));
insert into public.backfill_queue (league_external_id, season)
  select l, s from unnest(array[39,140,135,78,61,2]) l, unnest(array[2023,2024,2025,2026]) s;

do $$ declare t text; begin
  foreach t in array array['competitions','seasons','lineups','match_events','player_availability','bookmaker_odds','ingestion_logs','backfill_queue'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    if t not in ('ingestion_logs','backfill_queue') then
      execute format('grant select on public.%I to anon, authenticated', t);
      execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
    end if;
  end loop;
end $$;

create view public.data_quality_issues with (security_invoker = true) as
  select 'duplicate_fixture' as issue, (array_agg(id))[1] as fixture_id from public.fixtures group by home_team_id, away_team_id, kickoff_at having count(*) > 1
  union all select 'finished_without_score', f.id from public.fixtures f left join public.match_results r on r.fixture_id = f.id where f.status = 'finished' and r.id is null
  union all select 'score_on_unfinished_match', f.id from public.fixtures f join public.match_results r on r.fixture_id = f.id where f.status <> 'finished'
  union all select 'invalid_score', fixture_id from public.match_results where home_score < 0 or away_score < 0 or halftime_home_score > home_score or halftime_away_score > away_score
  union all select 'stale_fixture', id from public.fixtures where status in ('scheduled','live') and kickoff_at < now() - interval '6 hours'
  union all select 'missing_statistics', f.id from public.fixtures f where f.details_fetched_at is not null and not exists (select 1 from public.statistics s where s.fixture_id = f.id);
revoke all on public.data_quality_issues from anon, authenticated;

-- Cron authentication: random secret kept in Vault, never in the repo
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'ingest_cron_secret');
create function public.verify_ingest_secret(token text) returns boolean language sql security definer set search_path = '' as
  $$ select exists (select 1 from vault.decrypted_secrets where name = 'ingest_cron_secret' and decrypted_secret = token) $$;
revoke all on function public.verify_ingest_secret(text) from public, anon, authenticated;
grant execute on function public.verify_ingest_secret(text) to service_role;

-- Schedules (UTC), sized for the 100 requests/day free plan
select cron.schedule('football-' || j.job, j.cron, format($q$
  select net.http_post(url := 'https://aqswlbppkwvghtlxktka.supabase.co/functions/v1/ingest-football?job=%s',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ingest_cron_secret')),
    timeout_milliseconds := 150000) $q$, j.job))
from (values ('daily','10 0 * * *'), ('today','*/30 * * * *'), ('details','15 * * * *'), ('backfill','45 */6 * * *')) j(job, cron);



-- Provider switched to bigballsdata.com: the backfill job is no longer used
select cron.unschedule('football-backfill');