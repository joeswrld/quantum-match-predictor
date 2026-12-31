import { createFileRoute } from "@tanstack/react-router";
import { SimulationLab } from "@/app/lab";

export const Route = createFileRoute("/simulation")({
  validateSearch: (s: Record<string, unknown>): { fixture?: string } =>
    typeof s["fixture"] === "string" ? { fixture: s["fixture"] } : {},
  head: () => ({ meta: [{ title: "Simulation laboratory | Quantum Match" }] }),
  component: Page,
});

function Page() {
  const { fixture } = Route.useSearch();
  return <SimulationLab key={fixture ?? ""} fixture={fixture} />;
}
