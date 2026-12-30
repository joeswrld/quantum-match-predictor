-- Applied through the Supabase API (record copy).
alter table public.fixtures add column if not exists live_home_score int, add column if not exists live_away_score int;

-- every 3 minutes, but only when a match is in play, to protect the daily request allowance
select cron.schedule('football-live', '*/3 * * * *', $q$
  select net.http_post(url := 'https://aqswlbppkwvghtlxktka.supabase.co/functions/v1/ingest-football?job=live',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ingest_cron_secret')),
    timeout_milliseconds := 150000)
  where exists (select 1 from public.fixtures where data_source = 'bigballsdata'
    and kickoff_at between now() - interval '3 hours' and now() + interval '5 minutes') $q$);

-- Sportmonks leagues: every 5 minutes while one of their matches is in play
select cron.schedule('football-world-live', '*/5 * * * *', $q$
  select net.http_post(url := 'https://aqswlbppkwvghtlxktka.supabase.co/functions/v1/ingest-football?job=world',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ingest_cron_secret')),
    timeout_milliseconds := 150000)
  where exists (select 1 from public.fixtures where data_source = 'sportmonks'
    and kickoff_at between now() - interval '3 hours' and now() + interval '5 minutes') $q$);