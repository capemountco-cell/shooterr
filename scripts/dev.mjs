#!/usr/bin/env node
// Runs relay + TV + controller together. `--https` serves the controller (and TV)
// over self-signed HTTPS, which iOS needs before it will expose the gyroscope.
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const https = process.argv.includes("--https") || process.env.HTTPS === "1";
const pkgs = [
  { name: "relay", dir: "server", color: 35, cmd: ["run", "dev"] },
  { name: "tv", dir: "tv", color: 33, cmd: ["run", "dev"] },
  { name: "pad", dir: "controller", color: 36, cmd: ["run", "dev"] },
];

const missing = pkgs.filter((p) => !existsSync(join(root, p.dir, "node_modules")));
if (missing.length) {
  console.error(`Missing dependencies in ${missing.map((p) => p.dir).join(", ")}. Run: npm run game:install`);
  process.exit(1);
}

let ip = process.env.LAN_IP;
if (!ip) {
  for (const list of Object.values(networkInterfaces()))
    for (const a of list ?? []) if (!ip && a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) ip = a.address;
}
ip ??= "localhost";
const proto = https ? "https" : "http";

const children = pkgs.map((p) => {
  const child = spawn(process.platform === "win32" ? "npm.cmd" : "npm", p.cmd, {
    cwd: join(root, p.dir),
    env: { ...process.env, HTTPS: https ? "1" : "", LAN_IP: ip, FORCE_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  const tag = `\x1b[${p.color}m[${p.name.padEnd(5)}]\x1b[0m `;
  const pipe = (s) => s.on("data", (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => process.stdout.write(tag + l + "\n")));
  pipe(child.stdout);
  pipe(child.stderr);
  child.on("exit", (code) => {
    console.log(`${tag}exited (${code}); stopping everything`);
    shutdown(code ?? 1);
  });
  return child;
});

function shutdown(code = 0) {
  for (const c of children) if (c.exitCode === null) c.kill("SIGTERM");
  setTimeout(() => process.exit(code), 300);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

setTimeout(() => {
  console.log(`
  ┌──────────────────────────────────────────────────────────────┐
    TV (open on the big screen):  ${proto}://${ip}:5173
    Controller (phones scan QR):  ${proto}://${ip}:5174
    Relay:                        ws://${ip}:8787  (proxied at /ws)
    Debug overlay: press \` on the TV
  └──────────────────────────────────────────────────────────────┘${https ? "\n  HTTPS uses a self-signed cert: accept the warning on the TV and the phone." : ""}
`);
}, 1500);
