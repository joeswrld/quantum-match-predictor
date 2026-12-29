CREATE TABLE public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id text UNIQUE,
  name text NOT NULL,
  short_name text,
  country text,
  competition text,
  crest_url text,
  founded_year smallint,
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.teams TO anon, authenticated;
GRANT ALL ON public.teams TO service_role;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read teams" ON public.teams FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id text UNIQUE,
  current_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  name text NOT NULL,
  nationality text,
  position text,
  jersey_number smallint,
  date_of_birth date,
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.players TO anon, authenticated;
GRANT ALL ON public.players TO service_role;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read players" ON public.players FOR SELECT TO anon, authenticated USING (true);
CREATE INDEX players_current_team_id_idx ON public.players(current_team_id);

CREATE TABLE public.fixtures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id text UNIQUE,
  competition text NOT NULL,
  season text,
  matchday integer,
  kickoff_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled',
  venue text,
  home_team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  away_team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.fixtures TO anon, authenticated;
GRANT ALL ON public.fixtures TO service_role;
ALTER TABLE public.fixtures ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read fixtures" ON public.fixtures FOR SELECT TO anon, authenticated USING (true);
CREATE INDEX fixtures_kickoff_at_idx ON public.fixtures(kickoff_at);
CREATE INDEX fixtures_competition_kickoff_idx ON public.fixtures(competition, kickoff_at);
CREATE INDEX fixtures_status_kickoff_idx ON public.fixtures(status, kickoff_at);
CREATE INDEX fixtures_home_team_id_idx ON public.fixtures(home_team_id);
CREATE INDEX fixtures_away_team_id_idx ON public.fixtures(away_team_id);

CREATE TABLE public.match_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fixture_id uuid NOT NULL UNIQUE REFERENCES public.fixtures(id) ON DELETE CASCADE,
  home_score integer NOT NULL,
  away_score integer NOT NULL,
  halftime_home_score integer,
  halftime_away_score integer,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.match_results TO anon, authenticated;
GRANT ALL ON public.match_results TO service_role;
ALTER TABLE public.match_results ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read match results" ON public.match_results FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.statistics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fixture_id uuid REFERENCES public.fixtures(id) ON DELETE CASCADE,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  statistic_key text NOT NULL,
  value numeric NOT NULL,
  unit text,
  period text NOT NULL DEFAULT 'full_time',
  observed_at timestamptz,
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.statistics TO anon, authenticated;
GRANT ALL ON public.statistics TO service_role;
ALTER TABLE public.statistics ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read statistics" ON public.statistics FOR SELECT TO anon, authenticated USING (true);
CREATE INDEX statistics_fixture_id_idx ON public.statistics(fixture_id);
CREATE INDEX statistics_team_id_idx ON public.statistics(team_id);
CREATE INDEX statistics_player_id_idx ON public.statistics(player_id);
CREATE INDEX statistics_key_idx ON public.statistics(statistic_key);

CREATE TABLE public.prediction_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_name text NOT NULL,
  version_label text NOT NULL,
  model_type text NOT NULL DEFAULT 'classical',
  methodology text,
  status text NOT NULL DEFAULT 'draft',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_at timestamptz,
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (model_name, version_label)
);
GRANT SELECT ON public.prediction_versions TO anon, authenticated;
GRANT ALL ON public.prediction_versions TO service_role;
ALTER TABLE public.prediction_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read prediction versions" ON public.prediction_versions FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fixture_id uuid NOT NULL REFERENCES public.fixtures(id) ON DELETE CASCADE,
  prediction_version_id uuid NOT NULL REFERENCES public.prediction_versions(id) ON DELETE RESTRICT,
  generated_at timestamptz NOT NULL DEFAULT now(),
  probability_home numeric,
  probability_draw numeric,
  probability_away numeric,
  predicted_home_goals numeric,
  predicted_away_goals numeric,
  confidence_score numeric,
  recommendation text,
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.predictions TO anon, authenticated;
GRANT ALL ON public.predictions TO service_role;
ALTER TABLE public.predictions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read predictions" ON public.predictions FOR SELECT TO anon, authenticated USING (true);
CREATE INDEX predictions_fixture_id_idx ON public.predictions(fixture_id);
CREATE INDEX predictions_version_id_idx ON public.predictions(prediction_version_id);
CREATE INDEX predictions_generated_at_idx ON public.predictions(generated_at DESC);

CREATE TABLE public.simulations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fixture_id uuid REFERENCES public.fixtures(id) ON DELETE SET NULL,
  prediction_version_id uuid REFERENCES public.prediction_versions(id) ON DELETE SET NULL,
  engine text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  output jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.simulations TO anon, authenticated;
GRANT ALL ON public.simulations TO service_role;
ALTER TABLE public.simulations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read simulations" ON public.simulations FOR SELECT TO anon, authenticated USING (true);
CREATE INDEX simulations_fixture_id_idx ON public.simulations(fixture_id);
CREATE INDEX simulations_version_id_idx ON public.simulations(prediction_version_id);
CREATE INDEX simulations_status_idx ON public.simulations(status);

CREATE TABLE public.verification_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prediction_id uuid NOT NULL REFERENCES public.predictions(id) ON DELETE CASCADE,
  fixture_id uuid NOT NULL REFERENCES public.fixtures(id) ON DELETE CASCADE,
  observed_outcome text,
  is_correct boolean,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  verified_at timestamptz NOT NULL DEFAULT now(),
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.verification_records TO anon, authenticated;
GRANT ALL ON public.verification_records TO service_role;
ALTER TABLE public.verification_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read verification records" ON public.verification_records FOR SELECT TO anon, authenticated USING (true);
CREATE INDEX verification_prediction_id_idx ON public.verification_records(prediction_id);
CREATE INDEX verification_fixture_id_idx ON public.verification_records(fixture_id);

CREATE TABLE public.quantum_experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  algorithm text NOT NULL,
  backend text,
  qubit_count integer,
  shot_count integer,
  status text NOT NULL DEFAULT 'queued',
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_summary jsonb,
  execution_reference text,
  submitted_at timestamptz,
  completed_at timestamptz,
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.quantum_experiments TO anon, authenticated;
GRANT ALL ON public.quantum_experiments TO service_role;
ALTER TABLE public.quantum_experiments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read quantum experiments" ON public.quantum_experiments FOR SELECT TO anon, authenticated USING (true);
CREATE INDEX quantum_experiments_status_idx ON public.quantum_experiments(status);

CREATE TABLE public.model_performance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prediction_version_id uuid REFERENCES public.prediction_versions(id) ON DELETE SET NULL,
  metric_name text NOT NULL,
  metric_value numeric NOT NULL,
  sample_count integer,
  evaluation_split text,
  period_start date,
  period_end date,
  data_source text NOT NULL DEFAULT 'unknown',
  is_demo boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.model_performance TO anon, authenticated;
GRANT ALL ON public.model_performance TO service_role;
ALTER TABLE public.model_performance ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read model performance" ON public.model_performance FOR SELECT TO anon, authenticated USING (true);
CREATE INDEX model_performance_version_id_idx ON public.model_performance(prediction_version_id);
CREATE INDEX model_performance_metric_name_idx ON public.model_performance(metric_name);
CREATE INDEX model_performance_period_idx ON public.model_performance(period_start, period_end);

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER update_teams_updated_at BEFORE UPDATE ON public.teams FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_players_updated_at BEFORE UPDATE ON public.players FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_fixtures_updated_at BEFORE UPDATE ON public.fixtures FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_match_results_updated_at BEFORE UPDATE ON public.match_results FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_statistics_updated_at BEFORE UPDATE ON public.statistics FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_prediction_versions_updated_at BEFORE UPDATE ON public.prediction_versions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_predictions_updated_at BEFORE UPDATE ON public.predictions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_simulations_updated_at BEFORE UPDATE ON public.simulations FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_verification_records_updated_at BEFORE UPDATE ON public.verification_records FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_quantum_experiments_updated_at BEFORE UPDATE ON public.quantum_experiments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_model_performance_updated_at BEFORE UPDATE ON public.model_performance FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();