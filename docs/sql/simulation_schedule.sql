-- Apply after the "simulate" function is deployed. Uses the same vault secret as ingestion.
select cron.schedule('football-simulate', '*/10 * * * *', $job$
  select net.http_post(url := 'https://aqswlbppkwvghtlxktka.supabase.co/functions/v1/simulate?job=queue',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ingest_cron_secret')),
    timeout_milliseconds := 60000)
$job$);
