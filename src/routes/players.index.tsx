import { createFileRoute } from "@tanstack/react-router";
import { Directory } from "@/app/pages";

export const Route = createFileRoute("/players/")({
  head: () => ({ meta: [{ title: "Players | Quantum Match" }] }),
  component: () => <Directory kind="players" />,
});
