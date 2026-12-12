import { createFileRoute } from "@tanstack/react-router";
import { GameRedirect } from "@/lib/game-redirect";

// shooterr.lovable.app/tv → the game's big-screen page
export const Route = createFileRoute("/tv")({
  head: () => ({ meta: [{ title: "Highrise Holdout · TV" }] }),
  component: () => <GameRedirect to="/tv/index.html" />,
});
