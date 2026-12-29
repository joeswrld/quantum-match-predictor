import { createFileRoute } from "@tanstack/react-router";
import { TeamProfile } from "@/app/pages";

export const Route = createFileRoute("/teams/$id")({
  head: () => ({ meta: [{ title: "Team profile | Quantum Match" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <TeamProfile key={id} id={id} />;
}
