import { createFileRoute } from "@tanstack/react-router";
import { Directory } from "@/app/pages";

export const Route = createFileRoute("/teams/")({
  head: () => ({ meta: [{ title: "Teams | Quantum Match" }] }),
  component: () => <Directory kind="teams" />,
});
