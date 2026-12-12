# Highrise Holdout

A couch multiplayer peek-shooter. The game runs in a browser on the TV or a desktop, and players use their phones as controllers by scanning a QR code. Nothing to install (an optional native iPhone controller is in `ios/`).

**Online:** TV at `https://shooterr.lovable.app/tv/`, phones at `https://shooterr.lovable.app/play/` (once the Lovable site is published from this branch).

**Phone-only online play:** `https://shooterr.lovable.app/online` — tap *Play online* to be matched with anyone searching right now, *Skip* to get someone else, *Play a friend* for a 4-letter private code, and *Change* to pick your character, team colour and name. The whole match renders on each phone. One phone (the lower matchmaking id) hosts the rules; the other mirrors its snapshots. Code: `tv/online.html`, `tv/src/online/`.

Two players crouch behind concrete-block barriers on a rooftop construction site and take turns:

- **Shooter:** hold the big button to peek out and look down the scope, aim by turning the phone (gyro) or dragging your thumb, and **release to fire**. You get 3 bullets and 5 seconds.
- **Hider:** you're only visible while you hold *your* button. Stay down, or peek to bait. **If a shot misses while you're peeking, you get +1 bullet on your next turn** (up to +2).
- Body hit: 20 damage. **Headshot: 50.** Each block takes 2 hits, and a broken block leaves a gap that shots go through, even if the hider stays down.
- First to 0 HP loses the round. Best of 5. The roles swap every turn.

Modes: **1v1** (two phones, one TV) and **1 player vs bot** (UNIT-7, Easy / Normal / Hard).

```
tv/          Three.js game: authoritative game state, rendering, HUD, bot (Vite + TS)
controller/  phone controller: vanilla TS, mobile-first (Vite + TS)
server/      thin WebSocket relay for local/LAN play: rooms, 4-char codes, join, forwarding, reconnect (Node + ws)
shared/      wire protocol, ws relay client, Supabase Realtime transport (online play)
ios/         native iPhone controller (SwiftUI, XcodeGen) + its unit tests
public/tv, public/play   built TV and phone pages served by the Lovable site (npm run game:publish)
scripts/     dev runner, web publisher, OpenAI art generator
```

> The repo root is also a Lovable app (TanStack Start, `src/`). The game lives in the folders above and doesn't touch it. The `game*` npm scripts are the only shared files.

> **New here? Start with [GETTING_STARTED.md](GETTING_STARTED.md):** a plain-language guide to playing tonight.

## Run locally

Requires Node ≥ 22.18. The relay runs its TypeScript directly with Node's type stripping.

```sh
npm run game:install   # installs server/, tv/, controller/ deps (once)
npm run game           # relay :8787 + TV :5173 + controller :5174, all on 0.0.0.0
```

The terminal prints your LAN address. Open `http://<lan-ip>:5173` on the TV or laptop, then scan the QR code with a phone on the **same Wi-Fi**. You can also open `http://<lan-ip>:5174` and type the room code. Both Vite servers proxy `/ws` to the relay, so the phone only needs to reach port 5174.

**iPhone gyro:** iOS only exposes motion sensors to HTTPS pages. Use

```sh
npm run game:https     # self-signed HTTPS for TV and controller
```

and accept the certificate warning on both devices. Then tap *Enable motion aim* on the phone. Without HTTPS, thumb-drag aiming still works, and Android Chrome is the same.

If the QR code shows the wrong IP (VPNs and Docker add extra interfaces), run `LAN_IP=192.168.1.23 npm run game`.

### Controls without phones

| Key | Action |
| --- | --- |
| `1` / `B` / `D` | (lobby) start 1v1 / start vs bot / cycle bot difficulty |
| `Space` + mouse | play P1 (hold = peek/aim, mouse = aim, release = fire) |
| `K` | hold to peek as P2 |
| `R` / `Esc` | (match over) rematch / lobby |
| `` ` `` or `L` | **latency debug overlay** (or open the TV with `?debug=1`) |

The debug overlay shows fps, frame time, draw calls and triangles, TV↔relay RTT, and for each phone: the TV↔phone round trip, **one-way input→TV latency** (avg/p95/max, from a clock offset estimated on the lowest-RTT ping), input rate, time since the last input, and sequence gaps.

`?q=low` on the TV turns off antialiasing and caps pixel ratio at 1 for weak smart-TV GPUs.

### Tests

```sh
npm run game:test      # relay end-to-end test: host, join, relay both ways, full room, reconnect, TV resume
npm --prefix tv run typecheck && npm --prefix controller run typecheck
```

The iOS app's unit tests run in GitHub Actions (`.github/workflows/ios.yml`, macOS runner).

## iPhone app (optional)

`ios/` is a native SwiftUI controller (iOS 17+) that joins the same rooms as the web page: camera QR scan or typed code, 100 Hz CoreMotion gyro aim (no Safari permission prompt), Core Haptics for hits and shots (Safari on iPhone can't vibrate), and it remembers your name, sensitivity and seat.

- Build: the **iOS controller** workflow generates the Xcode project with XcodeGen, runs the unit tests on a simulator, builds an **unsigned Release `.ipa`** and uploads it as the `HighriseRemote-ipa` artifact.
- Install: sideload the `.ipa` with [Sideloadly](https://sideloadly.io) using your Apple ID (free accounts re-sign every 7 days).
- On a Mac: `brew install xcodegen && cd ios && xcodegen generate && open HighriseRemote.xcodeproj`.

## How it fits together

- **Two transports, same messages.** Online (the hosted `/tv/` and `/play/` pages and the iOS app) everything goes over a **Supabase Realtime broadcast channel** per room (`hh-room-<CODE>`, project *fillsign*), so there is no server to run. The TV hands out seats itself; phones announce with `join`, the TV answers `joined`, then `c` (phone → TV) and `v` (TV → phones) carry the same payloads as the relay. Locally, `npm run game` keeps the Node relay (works offline on a LAN); add `?transport=rt` to the TV URL to test the Supabase path in dev. Details: `shared/rt-transport.ts`. Nothing is stored in the database; only the public publishable key ships in the clients.

- **Relay (`server/`)** knows only envelopes. The TV sends `host` and gets a 4-character code (no `0/O/1/I`). Phones send `join`. After that it forwards `controller → TV` (tagged with the slot) and `TV → controller`. Phones get a `pid` stored in `localStorage`, so a reload or dropped Wi-Fi takes back the same seat (held for 20 s). The TV gets a token stored in `sessionStorage`, so reloading the TV keeps the room. An abandoned room expires 2 minutes after the TV leaves. A heartbeat cleans up dead sockets.
- **TV (`tv/`)** is authoritative. It runs the turn state machine, raycast hit detection against the real exposed pose and the surviving cover blocks, damage, rounds and the bot. It pushes a compact view to each phone (role, HP, ammo, timer, banner) and haptic patterns. If a phone drops mid-match, the game pauses until it reconnects.
- **Controller (`controller/`)** sends `{held, aimX, aimY}` on every change, plus a 2 Hz keepalive. Gyro aim integrates `devicemotion.rotationRate`, projected onto world up/right using `deviceorientation`. This avoids the gimbal lock you get when reading Euler angles from a phone held upright. Aim recentres on each press. Vibrates on fire and hit where `navigator.vibrate` exists (Android; iOS Safari doesn't support it).
- **Performance:** cel-shaded toon materials, no shadows, static scenery merged per material plus one merged outline shell (about 70 draw calls), under 10k triangles per frame (budget 50k), billboard sprites, instanced debris and sparks.

## Art (OpenAI)

All 2D art comes from the OpenAI Images API (`gpt-image-2`) and is committed, so nobody needs a key to play. The style is painted comic-book illustration: ink outlines, cel shading, warm sunny colour.

- **UI:** logo, icon, character portraits, lobby key art, skyline panorama.
- **Character sprites:** 6 poses per character (crouch / rise / aim × front / back). Peeking steps through crouch → rise → aim, with squash-and-stretch, recoil, hit-flinch and idle breathing layered on top. Each pose is generated through the edits endpoint with that character's portrait as a reference image, so all the poses are the same person or robot. In game they're billboards over an invisible low-poly rig that still does hit detection. `sprites.json` records where each painted head sits, so headshots line up with the art.
- **Textures:** cinderblock, roof concrete, barrel, container, crate, generator, cement sacks, safety cones. The 3D scene uses them with cel-shaded toon materials and one merged ink-outline shell.

To regenerate:

```sh
OPENAI_API_KEY=sk-... npm run game:art              # only missing images
OPENAI_API_KEY=sk-... npm run game:art -- --force   # everything (~33 images, a few minutes)
OPENAI_API_KEY=sk-... npm run game:art -- --only=keyart,sprite-a-aim-front
```

Options: `OPENAI_IMAGE_MODEL`, `OPENAI_IMAGE_QUALITY` (`low|medium|high`). Sprites and the logo are drawn on flat magenta. `scripts/post-art.py` (Python + Pillow + numpy) keys that out, crops, resizes and writes `sprites.json`. Behind an HTTP proxy, add `NODE_USE_ENV_PROXY=1`. All prompts are in `scripts/gen-art.mjs` and describe original characters (Rivet, Magpie, UNIT-7) and branding. If any sprite is missing, the game falls back to the primitive characters.

## Deploy

### On the Lovable site (recommended: no server)

```sh
npm run game:publish   # builds tv → public/tv/ and controller → public/play/ (Supabase transport)
```

Commit `public/tv` and `public/play`, then publish the Lovable project. The TV opens `https://<site>/tv/`, and its QR code points phones at `https://<site>/play/?c=CODE`.

### Self-hosted, with the Node relay

You deploy three things: the relay (always on), and the TV and controller as static sites.

### 1. Relay → Fly.io or Railway

**Fly.io** (uses `fly.toml` and `server/Dockerfile`, run from the repo root):

```sh
fly launch --no-deploy --copy-config   # pick an app name, or keep highrise-holdout-relay
fly deploy
# → wss://<app>.fly.dev
```

Rooms live in memory, so keep a **single** machine (`fly scale count 1`). `min_machines_running = 1` stops the relay from sleeping in the middle of a game.

**Railway:** create a service from this repo. `railway.json` points it at `server/Dockerfile` and `/health`. Generate a domain, and the relay is at `wss://<service>.up.railway.app`. Keep 1 replica.

### 2. TV and controller → any static host

Both are plain Vite builds. Set the URLs at build time:

```sh
VITE_RELAY_URL=wss://<relay-host> VITE_CONTROLLER_URL=https://<controller-host> npm --prefix tv run build
VITE_RELAY_URL=wss://<relay-host> npm --prefix controller run build
# upload tv/dist and controller/dist (Netlify, Vercel, Cloudflare Pages, S3+CloudFront, GitHub Pages…)
```

- The controller **must** be served over HTTPS for gyro on iOS. Every common static host does this.
- `VITE_CONTROLLER_URL` is the address in the TV's QR code. If you serve the controller from the same origin as the TV, you can leave it out.
- Overrides at runtime, handy for testing: `?relay=wss://…` on either page, `?ctrl=https://…` on the TV.

## Status / next steps

Done for v0: relay with room codes and reconnect, phone input on the TV, peek/shoot loop, turns, HP, headshots, destructible cover, bait bonus, best of 5, a bot with 3 difficulties, HUD with scope view, haptics, synthesized SFX, latency overlay, generated art.

Since then: online play over Supabase Realtime, hosting on the Lovable site at `/tv/` and `/play/`, a native iPhone controller.

Not yet: frame-by-frame animation (peeks use 3 painted frames plus procedural motion), more maps, a spectator view for a third phone, persistent stats, App Store / TestFlight distribution.

---

## Lovable

This repository is connected to [Lovable](https://lovable.dev/projects/0d0b4483-98bc-4ba7-9964-52d10cb5ada9). The Lovable app (`src/`, `npm run dev`) is separate from the game above.
