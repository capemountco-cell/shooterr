import type * as THREE from "three";
import type { TvNet } from "./net.ts";

// Latency / performance overlay. Toggle with ` (backquote) or L, or open with ?debug=1.

export class DebugOverlay {
  on = new URLSearchParams(location.search).has("debug");
  private el = document.getElementById("debug")!;
  private frames: number[] = [];
  private lastDraw = 0;

  constructor() {
    window.addEventListener("keydown", (e) => {
      if (e.code === "Backquote" || e.code === "KeyL") this.toggle();
    });
    this.el.classList.toggle("on", this.on);
  }

  toggle() {
    this.on = !this.on;
    this.el.classList.toggle("on", this.on);
  }

  frame(dtMs: number) {
    this.frames.push(dtMs);
    if (this.frames.length > 120) this.frames.shift();
  }

  draw(net: TvNet, renderer: THREE.WebGLRenderer, extra: string) {
    if (!this.on) return;
    const now = performance.now();
    if (now - this.lastDraw < 200) return;
    this.lastDraw = now;
    const avg = this.frames.reduce((a, b) => a + b, 0) / Math.max(1, this.frames.length);
    const worst = Math.max(0, ...this.frames);
    const info = renderer.info.render;
    const lines = [
      `HIGHRISE HOLDOUT · debug (\` to hide)`,
      `fps ${(1000 / avg).toFixed(0).padStart(3)}  frame avg ${avg.toFixed(1)}ms worst ${worst.toFixed(1)}ms`,
      `draws ${info.calls}  tris ${info.triangles}`,
      `relay ${net.connected ? "up" : "DOWN"}  room ${net.code || "-"}  tv↔relay rtt ${net.serverRtt.toFixed(0)}ms`,
      ``,
    ];
    net.pads.forEach((p, i) => {
      if (!p.connected) {
        lines.push(`P${i + 1}  not connected`);
        return;
      }
      const st = p.latencyStats();
      const age = p.lastInputAt ? now - p.lastInputAt : NaN;
      lines.push(
        `P${i + 1} ${p.name.padEnd(12)} rtt ${p.rtt.toFixed(0).padStart(3)}ms  ${p.held ? "HELD" : "----"}  aim ${fmt(p.x)},${fmt(p.y)}`,
        `   input→tv ${st ? `avg ${st.avg.toFixed(0)} p95 ${st.p95.toFixed(0)} max ${st.max.toFixed(0)}ms` : "(syncing clock…)"}`,
        `   rate ${p.rate}/s  last ${isNaN(age) ? "-" : age.toFixed(0) + "ms"} ago  seq ${p.seq}  gaps ${p.gaps}`,
      );
    });
    if (extra) lines.push("", extra);
    this.el.textContent = lines.join("\n");
  }
}

const fmt = (v: number) => (v >= 0 ? "+" : "") + v.toFixed(2);
