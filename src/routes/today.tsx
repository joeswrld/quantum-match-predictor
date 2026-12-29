import { createFileRoute } from "@tanstack/react-router";
import { Day } from "@/app/pages";

export const Route = createFileRoute("/today")({
  head: () => ({ meta: [{ title: "Today | Quantum Match" }] }),
  component: () => <Day name="Today" shift={0} />,
});
