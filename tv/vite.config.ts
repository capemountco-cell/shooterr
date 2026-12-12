import { defineConfig } from "vite";
import { networkInterfaces } from "node:os";

// The TV shows a QR code pointing phones at the controller dev server, so it
// needs this machine's LAN address rather than "localhost".
function lanIp(): string {
  if (process.env.LAN_IP) return process.env.LAN_IP;
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) return a.address;
    }
  }
  return "localhost";
}

const https = process.env.HTTPS === "1";
const relay = process.env.RELAY_TARGET ?? "ws://localhost:8787";

export default defineConfig({
  define: {
    __DEV_CONTROLLER_ORIGIN__: JSON.stringify(`${https ? "https" : "http"}://${lanIp()}:5174`),
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    fs: { allow: [".."] },
    proxy: { "/ws": { target: relay, ws: true } },
  },
  preview: { host: true, port: 4173 },
  build: {
    chunkSizeWarningLimit: 900,
    // index.html = the TV; online.html = phone-only online play
    rollupOptions: { input: { main: "index.html", online: "online.html" } },
  },
});
