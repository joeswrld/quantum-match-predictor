import { createFileRoute } from "@tanstack/react-router";
import { AllMatches } from "@/app/pages";

export const Route = createFileRoute("/matches/")({
  head: () => ({ meta: [{ title: "All matches | Quantum Match" }] }),
  component: AllMatches,
});
