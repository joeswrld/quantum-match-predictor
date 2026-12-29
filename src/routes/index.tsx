import { createFileRoute } from "@tanstack/react-router";
import { Dashboard } from "@/app/pages";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Dashboard | Quantum Match" }] }),
  component: Dashboard,
});
