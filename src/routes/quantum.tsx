import { createFileRoute } from "@tanstack/react-router";
import { Quantum } from "@/app/pages";

export const Route = createFileRoute("/quantum")({
  head: () => ({ meta: [{ title: "Quantum lab | Quantum Match" }] }),
  component: Quantum,
});
