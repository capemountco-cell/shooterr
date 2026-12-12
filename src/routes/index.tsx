import { createFileRoute } from "@tanstack/react-router";
import { GameRedirect } from "@/lib/game-redirect";

// The home page sends visitors straight to the game's TV screen (a static build
// in public/tv). Phones join from the QR code on that screen.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Highrise Holdout" },
      {
        name: "description",
        content: "Couch peek-shooter: the TV runs the game, phones are the controllers.",
      },
      { property: "og:title", content: "Highrise Holdout" },
      {
        property: "og:description",
        content: "Couch peek-shooter: the TV runs the game, phones are the controllers.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { httpEquiv: "refresh", content: "0; url=/tv/index.html" },
    ],
  }),
  component: Index,
});

function Index() {
  return <GameRedirect to="/tv/index.html" />;
}
