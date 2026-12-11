// Builds the TV and phone pages as static sites inside the Lovable app's public/
// folder, so the published site serves them at /tv/ and /play/:
//   https://<site>/tv/    the big screen
//   https://<site>/play/  phones (the TV's QR code points here)
// Hosted builds talk over Supabase Realtime (no relay server to run).
// Usage: npm run game:publish   (then commit public/tv and public/play and publish in Lovable)
import { execSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: "inherit", env: { ...process.env, VITE_TRANSPORT: "rt" } });

for (const [pkg, base] of [
  ["tv", "tv"],
  ["controller", "play"],
]) {
  const dir = join(root, pkg);
  if (!existsSync(join(dir, "node_modules"))) run("npm install", dir);
  run("npx tsc --noEmit", dir);
  run(`npx vite build --base=/${base}/ --outDir=dist-web --emptyOutDir`, dir);
  const out = join(root, "public", base);
  rmSync(out, { recursive: true, force: true });
  cpSync(join(dir, "dist-web"), out, { recursive: true });
  rmSync(join(dir, "dist-web"), { recursive: true, force: true });
  console.log(`✓ ${pkg} → public/${base}/`);
}
