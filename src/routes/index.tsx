import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";

// The home page sends visitors straight to the game's TV screen (/tv/, a static
// build in public/tv). Phones join from the QR code on that screen (/play/).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Highrise Holdout" },
      { name: "description", content: "Couch peek-shooter: the TV runs the game, phones are the controllers." },
      { property: "og:title", content: "Highrise Holdout" },
      { property: "og:description", content: "Couch peek-shooter: the TV runs the game, phones are the controllers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { httpEquiv: "refresh", content: "0; url=/tv/" },
    ],
  }),
  component: Index,
});

function Index() {
  useEffect(() => {
    window.location.replace("/tv/");
  }, []);
  return (
    <main className="min-h-dvh bg-background">
      <noscript>
        <a href="/tv/">Open the game</a>
      </noscript>
    </main>
  );
}
