import { defineConfig } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// HTTPS=1 serves the controller over https (self-signed). iOS only exposes the
// gyroscope to secure pages, so use `npm run game:https` when testing on an iPhone.
const https = process.env.HTTPS === "1";
const relay = process.env.RELAY_TARGET ?? "ws://localhost:8787";

export default defineConfig({
  plugins: https ? [basicSsl()] : [],
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    fs: { allow: [".."] },
    proxy: { "/ws": { target: relay, ws: true } },
  },
  preview: { host: true, port: 4174 },
});
