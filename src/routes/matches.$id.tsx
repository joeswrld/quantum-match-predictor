import { createFileRoute } from "@tanstack/react-router";
import { MatchDetails } from "@/app/pages";

export const Route = createFileRoute("/matches/$id")({
  head: () => ({ meta: [{ title: "Match details | Quantum Match" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <MatchDetails key={id} id={id} />;
}
