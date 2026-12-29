import { createFileRoute } from "@tanstack/react-router";
import { Performance } from "@/app/pages";

export const Route = createFileRoute("/performance")({
  head: () => ({ meta: [{ title: "Performance | Quantum Match" }] }),
  component: Performance,
});
