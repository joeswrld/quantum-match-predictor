import { createFileRoute } from "@tanstack/react-router";
import { Day } from "@/app/pages";

export const Route = createFileRoute("/yesterday")({
  head: () => ({ meta: [{ title: "Yesterday | Quantum Match" }] }),
  component: () => <Day name="Yesterday" shift={-1} />,
});
