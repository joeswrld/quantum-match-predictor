import { createFileRoute } from "@tanstack/react-router";
import { Simulation } from "@/app/pages";

export const Route = createFileRoute("/simulation")({
  head: () => ({ meta: [{ title: "Simulation centre | Quantum Match" }] }),
  component: Simulation,
});
