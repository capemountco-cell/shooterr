import { createFileRoute } from "@tanstack/react-router";
import { GameRedirect } from "@/lib/game-redirect";

// shooterr.lovable.app/play?c=CODE → the phone controller (keeps the room code)
export const Route = createFileRoute("/play")({
  head: () => ({ meta: [{ title: "Highrise Holdout · Controller" }] }),
  component: () => <GameRedirect to="/play/index.html" />,
});
