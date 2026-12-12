// iOS Safari ignores user-scalable=no, so a quick double tap (or a pinch) zooms a
// game page in and leaves the controls off-screen. Block both.
export function preventZoom() {
  for (const ev of ["gesturestart", "gesturechange", "gestureend"]) {
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  }
  document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });
  let lastEnd = 0;
  document.addEventListener(
    "touchend",
    (e) => {
      const now = e.timeStamp;
      const t = e.target as HTMLElement | null;
      const typing = t?.closest("input, textarea, select");
      // a second tap within 350 ms is what Safari turns into a zoom
      if (!typing && now - lastEnd < 350) e.preventDefault();
      lastEnd = now;
    },
    { passive: false },
  );
  document.addEventListener("touchmove", (e) => (e as TouchEvent).touches.length > 1 && e.preventDefault(), { passive: false });
}
