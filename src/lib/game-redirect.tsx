import { useEffect } from "react";

// The game's TV and phone pages are static builds in public/tv and public/play.
// The host serves them at /tv/index.html and /play/index.html (it strips the
// trailing slash from /tv/, so folder indexes don't resolve on their own).
export function GameRedirect({
  to,
}: {
  to: "/tv/index.html" | "/play/index.html" | "/tv/online.html";
}) {
  useEffect(() => {
    window.location.replace(to + window.location.search);
  }, [to]);
  return (
    <main className="min-h-dvh bg-background">
      <noscript>
        <a href={to}>Open the game</a>
      </noscript>
    </main>
  );
}
