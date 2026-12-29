export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      fixtures: {
        Row: {
          away_team_id: string
          competition: string
          created_at: string
          data_source: string
          external_id: string | null
          home_team_id: string
          id: string
          is_demo: boolean
          kickoff_at: string
          matchday: number | null
          season: string | null
          status: string
          updated_at: string
          venue: string | null
        }
        ComputedFields: never
        Insert: {
          away_team_id: string
          competition: string
          created_at?: string
          data_source?: string
          external_id?: string | null
          home_team_id: string
          id?: string
          is_demo?: boolean
          kickoff_at: string
          matchday?: number | null
          season?: string | null
          status?: string
          updated_at?: string
          venue?: string | null
        }
        Update: {
          away_team_id?: string
          competition?: string
          created_at?: string
          data_source?: string
          external_id?: string | null
          home_team_id?: string
          id?: string
          is_demo?: boolean
          kickoff_at?: string
          matchday?: number | null
          season?: string | null
          status?: string
          updated_at?: string
          venue?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fixtures_away_team_id_fkey"
            columns: ["away_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fixtures_home_team_id_fkey"
            columns: ["home_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      match_results: {
        Row: {
          away_score: number
          created_at: string
          data_source: string
          fixture_id: string
          halftime_away_score: number | null
          halftime_home_score: number | null
          home_score: number
          id: string
          is_demo: boolean
          recorded_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          away_score: number
          created_at?: string
          data_source?: string
          fixture_id: string
          halftime_away_score?: number | null
          halftime_home_score?: number | null
          home_score: number
          id?: string
          is_demo?: boolean
          recorded_at?: string
          updated_at?: string
        }
        Update: {
          away_score?: number
          created_at?: string
          data_source?: string
          fixture_id?: string
          halftime_away_score?: number | null
          halftime_home_score?: number | null
          home_score?: number
          id?: string
          is_demo?: boolean
          recorded_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_results_fixture_id_fkey"
            columns: ["fixture_id"]
            isOneToOne: true
            referencedRelation: "fixtures"
            referencedColumns: ["id"]
          },
        ]
      }
      model_performance: {
        Row: {
          created_at: string
          data_source: string
          evaluation_split: string | null
          id: string
          is_demo: boolean
          metadata: NonNullable<Json>
          metric_name: string
          metric_value: number
          period_end: string | null
          period_start: string | null
          prediction_version_id: string | null
          sample_count: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data_source?: string
          evaluation_split?: string | null
          id?: string
          is_demo?: boolean
          metadata?: NonNullable<Json>
          metric_name: string
          metric_value: number
          period_end?: string | null
          period_start?: string | null
          prediction_version_id?: string | null
          sample_count?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          data_source?: string
          evaluation_split?: string | null
          id?: string
          is_demo?: boolean
          metadata?: NonNullable<Json>
          metric_name?: string
          metric_value?: number
          period_end?: string | null
          period_start?: string | null
          prediction_version_id?: string | null
          sample_count?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "model_performance_prediction_version_id_fkey"
            columns: ["prediction_version_id"]
            isOneToOne: false
            referencedRelation: "prediction_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      players: {
        Row: {
          created_at: string
          current_team_id: string | null
          data_source: string
          date_of_birth: string | null
          external_id: string | null
          id: string
          is_demo: boolean
          jersey_number: number | null
          name: string
          nationality: string | null
          position: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_team_id?: string | null
          data_source?: string
          date_of_birth?: string | null
          external_id?: string | null
          id?: string
          is_demo?: boolean
          jersey_number?: number | null
          name: string
          nationality?: string | null
          position?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          current_team_id?: string | null
          data_source?: string
          date_of_birth?: string | null
          external_id?: string | null
          id?: string
          is_demo?: boolean
          jersey_number?: number | null
          name?: string
          nationality?: string | null
          position?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "players_current_team_id_fkey"
            columns: ["current_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      prediction_versions: {
        Row: {
          created_at: string
          data_source: string
          id: string
          is_demo: boolean
          metadata: NonNullable<Json>
          methodology: string | null
          model_name: string
          model_type: string
          published_at: string | null
          status: string
          updated_at: string
          version_label: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data_source?: string
          id?: string
          is_demo?: boolean
          metadata?: NonNullable<Json>
          methodology?: string | null
          model_name: string
          model_type?: string
          published_at?: string | null
          status?: string
          updated_at?: string
          version_label: string
        }
        Update: {
          created_at?: string
          data_source?: string
          id?: string
          is_demo?: boolean
          metadata?: NonNullable<Json>
          methodology?: string | null
          model_name?: string
          model_type?: string
          published_at?: string | null
          status?: string
          updated_at?: string
          version_label?: string
        }
        Relationships: []
      }
      predictions: {
        Row: {
          confidence_score: number | null
          created_at: string
          data_source: string
          fixture_id: string
          generated_at: string
          id: string
          is_demo: boolean
          predicted_away_goals: number | null
          predicted_home_goals: number | null
          prediction_version_id: string
          probability_away: number | null
          probability_draw: number | null
          probability_home: number | null
          recommendation: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confidence_score?: number | null
          created_at?: string
          data_source?: string
          fixture_id: string
          generated_at?: string
          id?: string
          is_demo?: boolean
          predicted_away_goals?: number | null
          predicted_home_goals?: number | null
          prediction_version_id: string
          probability_away?: number | null
          probability_draw?: number | null
          probability_home?: number | null
          recommendation?: string | null
          updated_at?: string
        }
        Update: {
          confidence_score?: number | null
          created_at?: string
          data_source?: string
          fixture_id?: string
          generated_at?: string
          id?: string
          is_demo?: boolean
          predicted_away_goals?: number | null
          predicted_home_goals?: number | null
          prediction_version_id?: string
          probability_away?: number | null
          probability_draw?: number | null
          probability_home?: number | null
          recommendation?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "predictions_fixture_id_fkey"
            columns: ["fixture_id"]
            isOneToOne: false
            referencedRelation: "fixtures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "predictions_prediction_version_id_fkey"
            columns: ["prediction_version_id"]
            isOneToOne: false
            referencedRelation: "prediction_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      quantum_experiments: {
        Row: {
          algorithm: string
          backend: string | null
          completed_at: string | null
          configuration: NonNullable<Json>
          created_at: string
          data_source: string
          execution_reference: string | null
          id: string
          is_demo: boolean
          name: string
          qubit_count: number | null
          result_summary: Json | null
          shot_count: number | null
          status: string
          submitted_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          algorithm: string
          backend?: string | null
          completed_at?: string | null
          configuration?: NonNullable<Json>
          created_at?: string
          data_source?: string
          execution_reference?: string | null
          id?: string
          is_demo?: boolean
          name: string
          qubit_count?: number | null
          result_summary?: Json | null
          shot_count?: number | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          algorithm?: string
          backend?: string | null
          completed_at?: string | null
          configuration?: NonNullable<Json>
          created_at?: string
          data_source?: string
          execution_reference?: string | null
          id?: string
          is_demo?: boolean
          name?: string
          qubit_count?: number | null
          result_summary?: Json | null
          shot_count?: number | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      simulations: {
        Row: {
          completed_at: string | null
          configuration: NonNullable<Json>
          created_at: string
          data_source: string
          engine: string
          fixture_id: string | null
          id: string
          is_demo: boolean
          output: Json | null
          prediction_version_id: string | null
          started_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          configuration?: NonNullable<Json>
          created_at?: string
          data_source?: string
          engine: string
          fixture_id?: string | null
          id?: string
          is_demo?: boolean
          output?: Json | null
          prediction_version_id?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          configuration?: NonNullable<Json>
          created_at?: string
          data_source?: string
          engine?: string
          fixture_id?: string | null
          id?: string
          is_demo?: boolean
          output?: Json | null
          prediction_version_id?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "simulations_fixture_id_fkey"
            columns: ["fixture_id"]
            isOneToOne: false
            referencedRelation: "fixtures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "simulations_prediction_version_id_fkey"
            columns: ["prediction_version_id"]
            isOneToOne: false
            referencedRelation: "prediction_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      statistics: {
        Row: {
          created_at: string
          data_source: string
          fixture_id: string | null
          id: string
          is_demo: boolean
          observed_at: string | null
          period: string
          player_id: string | null
          statistic_key: string
          team_id: string | null
          unit: string | null
          updated_at: string
          value: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data_source?: string
          fixture_id?: string | null
          id?: string
          is_demo?: boolean
          observed_at?: string | null
          period?: string
          player_id?: string | null
          statistic_key: string
          team_id?: string | null
          unit?: string | null
          updated_at?: string
          value: number
        }
        Update: {
          created_at?: string
          data_source?: string
          fixture_id?: string | null
          id?: string
          is_demo?: boolean
          observed_at?: string | null
          period?: string
          player_id?: string | null
          statistic_key?: string
          team_id?: string | null
          unit?: string | null
          updated_at?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "statistics_fixture_id_fkey"
            columns: ["fixture_id"]
            isOneToOne: false
            referencedRelation: "fixtures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statistics_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statistics_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          competition: string | null
          country: string | null
          created_at: string
          crest_url: string | null
          data_source: string
          external_id: string | null
          founded_year: number | null
          id: string
          is_demo: boolean
          name: string
          short_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          competition?: string | null
          country?: string | null
          created_at?: string
          crest_url?: string | null
          data_source?: string
          external_id?: string | null
          founded_year?: number | null
          id?: string
          is_demo?: boolean
          name: string
          short_name?: string | null
          updated_at?: string
        }
        Update: {
          competition?: string | null
          country?: string | null
          created_at?: string
          crest_url?: string | null
          data_source?: string
          external_id?: string | null
          founded_year?: number | null
          id?: string
          is_demo?: boolean
          name?: string
          short_name?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      verification_records: {
        Row: {
          created_at: string
          data_source: string
          fixture_id: string
          id: string
          is_correct: boolean | null
          is_demo: boolean
          metrics: NonNullable<Json>
          observed_outcome: string | null
          prediction_id: string
          updated_at: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data_source?: string
          fixture_id: string
          id?: string
          is_correct?: boolean | null
          is_demo?: boolean
          metrics?: NonNullable<Json>
          observed_outcome?: string | null
          prediction_id: string
          updated_at?: string
          verified_at?: string
        }
        Update: {
          created_at?: string
          data_source?: string
          fixture_id?: string
          id?: string
          is_correct?: boolean | null
          is_demo?: boolean
          metrics?: NonNullable<Json>
          observed_outcome?: string | null
          prediction_id?: string
          updated_at?: string
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_records_fixture_id_fkey"
            columns: ["fixture_id"]
            isOneToOne: false
            referencedRelation: "fixtures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_records_prediction_id_fkey"
            columns: ["prediction_id"]
            isOneToOne: false
            referencedRelation: "predictions"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
