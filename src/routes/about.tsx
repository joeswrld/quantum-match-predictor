import { createFileRoute } from "@tanstack/react-router";
import { About } from "@/app/pages";

export const Route = createFileRoute("/about")({
  head: () => ({ meta: [{ title: "About | Quantum Match" }] }),
  component: About,
});
