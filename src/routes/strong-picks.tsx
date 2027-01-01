import { createFileRoute } from "@tanstack/react-router";
import { StrongPicks } from "@/app/strong-picks";

export const Route = createFileRoute("/strong-picks")({
  head: () => ({ meta: [{ title: "Strong picks | Quantum Match" }] }),
  component: StrongPicks,
});
