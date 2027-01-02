import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useRecords } from "./data";

export type Published = {
  fixture_id: string;
  over05_probability: number | null;
  btts_yes_probability: number | null;
  over_probability: number;
  under_probability: number;
  odd_probability: number;
  even_probability: number;
  expected_total: number;
  verification_status: string;
};
const db = supabase as unknown as SupabaseClient;

/** Newest published record for each fixture. */
export function usePublished() {
  const { data } = useRecords<Published>(["published-all"], () =>
    db
      .from("odd_even_predictions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000),
  );
  const latest = new Map<string, Published>();
  for (const row of data ?? []) if (!latest.has(row.fixture_id)) latest.set(row.fixture_id, row);
  return latest;
}

export const STRONG = 0.8;
export const isStrong = (p: Published) =>
  p.verification_status === "PASS" && p.over_probability >= STRONG;

export const STRONG_05 = 0.95;
export const isStrong05 = (p: Published) =>
  p.verification_status === "PASS" && (p.over05_probability ?? 0) >= STRONG_05;

export const FILTERS: Record<string, (p: Published) => boolean> = {
  "Strong picks only": (p) => isStrong(p) || isStrong05(p),
  "Over 1.5 at 75% or more": (p) => p.over_probability >= 0.75,
  "Under 1.5 at 35% or more": (p) => p.under_probability >= 0.35,
  "BTTS Yes more likely": (p) => (p.btts_yes_probability ?? 0) > 0.5,
  "BTTS No more likely": (p) => p.btts_yes_probability != null && p.btts_yes_probability < 0.5,
  "Odd more likely": (p) => p.odd_probability > p.even_probability,
  "Even more likely": (p) => p.even_probability > p.odd_probability,
};
