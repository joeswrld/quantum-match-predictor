import { createFileRoute } from "@tanstack/react-router";
import { PlayerProfile } from "@/app/pages";

export const Route = createFileRoute("/players/$id")({
  head: () => ({ meta: [{ title: "Player profile | Quantum Match" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <PlayerProfile key={id} id={id} />;
}
