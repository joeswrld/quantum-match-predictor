import { createFileRoute } from "@tanstack/react-router";
import { Verification } from "@/app/pages";

export const Route = createFileRoute("/verification")({
  head: () => ({ meta: [{ title: "Verification centre | Quantum Match" }] }),
  component: Verification,
});
