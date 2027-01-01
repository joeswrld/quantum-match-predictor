-- Run against a development database. Everything is rolled back.
begin;
do $$
declare fx uuid; r uuid; bad uuid; gate text;
begin
  select id into fx from fixtures where kickoff_at > now() limit 1;
  insert into simulation_runs (run_key, fixture_id, engine_version, model_version, seed, status, expected_home, expected_away, iterations, config)
  values ('test-bad', fx, 't', 't', 't', 'completed', 1.4, 1.1, 10000, '{"model":"independent"}') returning id into bad;
  -- odd/even values that do not match the exact formula must be rejected
  insert into simulation_results (run_id, verification_status, initial, monte_carlo, analytic, final, confidence_intervals, standard_errors, detail)
  values (bad, 'VERIFIED', '{}', '{"total_odd":0.9,"total_even":0.1,"over_1_5":0.7127,"under_1_5":0.2873}', '{}', '{}', '{}', '{}', '{}');
  select verification_status into gate from odd_even_predictions where run_id = bad;
  assert gate = 'REJECT', 'expected REJECT, got ' || coalesce(gate, 'no row');
end $$;
rollback;
