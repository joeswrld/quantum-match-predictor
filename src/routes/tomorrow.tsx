import { createFileRoute } from "@tanstack/react-router";
import { Day } from "@/app/pages";

export const Route = createFileRoute("/tomorrow")({
  head: () => ({ meta: [{ title: "Tomorrow | Quantum Match" }] }),
  component: () => <Day name="Tomorrow" shift={1} />,
});
