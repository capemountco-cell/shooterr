import { createFileRoute } from "@tanstack/react-router";
import { GameRedirect } from "@/lib/game-redirect";

// shooterr.lovable.app/online → phone-only online play (random matchmaking, friend codes)
export const Route = createFileRoute("/online")({
  head: () => ({ meta: [{ title: "Highrise Holdout · Online" }] }),
  component: () => <GameRedirect to="/tv/online.html" />,
});
