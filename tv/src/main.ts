import "./style.css";
import * as THREE from "three";
import type { CtrlView, Difficulty, Slot } from "../../shared/protocol.ts";
import { buildWorld } from "./world.ts";
import { Fx } from "./fx.ts";
import { Game, MAX_HP, MIN_AIM_TIME, type Mode } from "./game.ts";
import { TvNet } from "./net.ts";
import { Hud } from "./hud.ts";
import { DebugOverlay } from "./debug.ts";
import { sfx, unlockAudio } from "./audio.ts";

const params = new URLSearchParams(location.search);
const lowQ = params.get("q") === "low";

// ---------- renderer ----------
const canvas = document.getElementById("gl") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowQ, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowQ ? 1 : 1.5));
renderer.shadowMap.enabled = false;
const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

const world = buildWorld();
const fx = new Fx(world.scene);
const game = new Game(world, fx);
const net = new TvNet();
const hud = new Hud();
const debug = new DebugOverlay();

// Hosted: the phone page lives at /play/ on the same site. Dev: the controller's own Vite server.
const controllerOrigin =
  params.get("ctrl") ??
  import.meta.env["VITE_CONTROLLER_URL"] ??
  (import.meta.env.DEV ? __DEV_CONTROLLER_ORIGIN__ : `${location.origin}/play/index.html`);
// pass an explicit ?transport= on to the phones so both ends talk over the same thing
const joinExtra = params.get("transport") ? `&transport=${params.get("transport")}` : "";

// ---------- who controls whom ----------
// padFor[player] = which phone slot drives that player (null = bot or keyboard only)
let padFor: [Slot | null, Slot | null] = [0, 1];
let boundAtStart: [boolean, boolean] = [false, false];
let difficulty: Difficulty = 1;
const DIFF_NAMES = ["Easy", "Normal", "Hard"];

function host(): Slot | null {
  return net.pads[0].connected ? 0 : net.pads[1].connected ? 1 : null;
}

function start(mode: Mode, d: Difficulty = difficulty) {
  difficulty = d;
  const h = host() ?? 0;
  padFor = mode === "bot" ? [h, null] : [0, 1];
  boundAtStart = [0, 1].map((i) => {
    const pad = padFor[i];
    return pad !== null && net.pads[pad].connected;
  }) as [boolean, boolean];
  const names: [string, string] = [
    padFor[0] !== null ? net.pads[padFor[0]].name : "",
    padFor[1] !== null ? net.pads[padFor[1]].name : "",
  ];
  game.startMatch(mode, d, names.map((n) => (/^P\d$/.test(n) ? "" : n.toUpperCase())) as [string, string]);
  hud.setLobby(false);
  hud.overlay(null);
  pushViews(true);
}

net.onCmd = (slot, m) => {
  if (slot !== host()) return;
  if (m.c === "start1v1" && !game.inMatch && net.pads[0].connected && net.pads[1].connected) start("1v1");
  else if (m.c === "startBot" && !game.inMatch) start("bot", m.d ?? 1);
  else if (m.c === "rematch" && game.phase === "matchEnd") start(game.mode, game.difficulty);
  else if (m.c === "lobby" && game.phase === "matchEnd") toLobby();
};
net.onPeer = () => pushViews(true);

function toLobby() {
  game.toLobby();
  hud.setLobby(true);
  hud.overlay(null);
  pushViews(true);
}

// ---------- keyboard / mouse fallback ----------
const kbHeld: [boolean, boolean] = [false, false];
const mouseAim = { x: 0, y: 0 };
window.addEventListener("keydown", (e) => {
  unlockAudio();
  if (e.repeat) return;
  if (e.code === "Space") kbHeld[0] = true;
  if (e.code === "KeyK") kbHeld[1] = true;
  if (!game.inMatch) {
    if (e.code === "Digit1") start("1v1");
    if (e.code === "KeyB") start("bot");
    if (e.code === "KeyD") difficulty = ((difficulty + 1) % 3) as Difficulty;
  } else if (game.phase === "matchEnd") {
    if (e.code === "KeyR") start(game.mode, game.difficulty);
    if (e.code === "Escape") toLobby();
  }
  if (e.code === "Space") e.preventDefault();
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") kbHeld[0] = false;
  if (e.code === "KeyK") kbHeld[1] = false;
});
window.addEventListener("mousemove", (e) => {
  mouseAim.x = THREE.MathUtils.clamp((e.clientX / window.innerWidth - 0.5) * 2.4, -1, 1);
  mouseAim.y = THREE.MathUtils.clamp(-(e.clientY / window.innerHeight - 0.5) * 2.4, -1, 1);
});
window.addEventListener("pointerdown", unlockAudio);

function applyInputs() {
  for (const p of game.players) {
    if (p.isBot) continue;
    const padSlot = padFor[p.slot];
    const pad = padSlot !== null ? net.pads[padSlot] : null;
    const kb = kbHeld[p.slot]!;
    const padHeld = !!pad?.connected && pad.held;
    p.held = kb || padHeld;
    if (padHeld) {
      p.aimX = pad!.x;
      p.aimY = pad!.y;
    } else if (kb) {
      p.aimX = mouseAim.x;
      p.aimY = mouseAim.y;
    }
  }
}

// ---------- game events -> fx / sound / haptics / popups ----------
let recoil = 0;
let shake = 0;
const focusSlot = (): Slot => {
  const sh = game.players[game.shooter];
  return sh.isBot ? game.defender : game.shooter;
};
game.events.onShot = (e) => {
  sfx.shot();
  recoil = 1;
  world.chars[e.shooter].recoil();
  shake = Math.max(shake, 0.15);
  const df = game.defender;
  buzz(e.shooter, [25]);
  if (e.kind === "head" || e.kind === "body") {
    e.kind === "head" ? sfx.head() : sfx.hit();
    hud.pop(e.kind === "head" ? "HEADSHOT!" : `-${e.damage}`, e.kind === "head" ? "" : "red");
    buzz(df, e.kind === "head" ? [120, 50, 200] : [90, 40, 90]);
    buzz(e.shooter, [25, 40, 35]);
    if (focusSlot() === df) hud.damageFlash();
    shake = 0.35;
  } else if (e.kind === "cover") {
    sfx.chip();
    if (e.blockDestroyed) hud.pop("COVER BROKEN", "small");
  }
  if (e.killed) setTimeout(() => sfx.win(), 400);
  pushViews(true);
};
game.events.onBonus = (slot) => {
  sfx.bonus();
  hud.pop(`${game.players[slot].name}: +1 BULLET`, "small");
  buzz(slot, [20, 30, 20]);
};
game.events.onPhase = (p) => {
  if (p === "turn") sfx.tick();
  if (p === "matchEnd") {
    const w = game.players[game.winner!];
    hud.overlay(`${w.name} wins`, `${game.players[0].rounds} – ${game.players[1].rounds} · rematch from P1's phone (or R) · Esc for lobby`, w.color);
  }
  pushViews(true);
};

function buzz(player: Slot, p: number[]) {
  const pad = padFor[player];
  if (pad !== null) net.to(pad, { k: "buzz", p });
}

// ---------- controller views ----------
let lastViews = 0;
function pushViews(force = false) {
  const now = performance.now();
  if (!force && now - lastViews < 100) return;
  lastViews = now;
  const h = host();
  for (const padSlot of [0, 1] as const) {
    const pad = net.pads[padSlot];
    if (!pad.connected) continue;
    const playerIdx = padFor[0] === padSlot ? 0 : padFor[1] === padSlot ? 1 : null;
    const v: CtrlView = {
      screen: "lobby",
      role: "wait",
      name: pad.name,
      color: padSlot === 0 ? "#ff8a1f" : "#2fd0e8",
      host: padSlot === h,
      hp: MAX_HP,
      maxHp: MAX_HP,
      ammo: 0,
      timeLeft: 0,
      rounds: [0, 0],
      banner: "",
      canStart1v1: net.pads[0].connected && net.pads[1].connected,
    };
    if (game.inMatch && playerIdx !== null) {
      const me = game.players[playerIdx];
      const other = game.players[1 - playerIdx]!;
      const live = game.phase === "turn" || game.phase === "intro";
      v.screen = game.phase === "matchEnd" ? "over" : "game";
      v.role = live ? (game.shooter === playerIdx ? "shoot" : "hide") : "wait";
      v.name = me.name;
      v.color = me.color;
      v.hp = me.hp;
      v.ammo = game.shooter === playerIdx ? game.ammo : 0;
      v.timeLeft = game.phase === "turn" ? game.timeLeft : 0;
      v.rounds = [me.rounds, other.rounds];
      v.banner =
        game.phase === "roundIntro"
          ? `ROUND ${game.round}`
          : game.phase === "roundEnd"
            ? game.players[game.shooter].slot === playerIdx
              ? "ROUND WON"
              : "ROUND LOST"
            : v.role === "shoot"
              ? "YOU SHOOT"
              : v.role === "hide"
                ? "ENEMY IS SHOOTING"
                : "";
      v.won = game.winner === playerIdx;
    } else if (game.inMatch) {
      v.screen = "game";
      v.banner = "Spectating";
    }
    net.to(padSlot, { k: "view", v });
  }
}

// ---------- camera ----------
const camPos = new THREE.Vector3(0, 8, -20);
const camLook = new THREE.Vector3();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
let scopeAmt = 0;

function updateCamera(dt: number, t: number) {
  const k = 1 - Math.exp(-dt * 7);
  let fov = 50;
  const wantPos = tmpA;
  const wantLook = tmpB;
  let scoped = false;

  if (!game.inMatch) {
    const a = t * 0.08;
    wantPos.set(Math.sin(a) * 17, 6.5, Math.cos(a) * 17);
    wantLook.set(0, 1, 0);
  } else if (game.phase === "roundEnd" || game.phase === "matchEnd" || (game.phase === "post" && game.players[game.defender].hp <= 0)) {
    const w = game.phase === "matchEnd" ? game.winner! : game.shooter;
    const c = world.chars[w];
    const f = c.facing;
    wantPos.set(c.root.position.x + 1.2 * f, 1.9, c.root.position.z + 3.2 * f);
    wantLook.set(c.root.position.x, 1.3, c.root.position.z);
    if (game.phase === "post") {
      const loser = world.chars[game.defender];
      wantPos.set(loser.root.position.x - 2.5, 2.4, loser.root.position.z - 4 * loser.facing);
      wantLook.set(loser.root.position.x, 0.8, loser.root.position.z);
    }
  } else {
    const focus = focusSlot();
    const c = world.chars[focus];
    const f = c.facing;
    const sh = game.players[game.shooter];
    scoped = focus === game.shooter && sh.aiming && game.time - sh.aimStart > MIN_AIM_TIME * 0.5;
    if (scoped) {
      const eye = c.eye(wantPos);
      const dir = game.aimDir(game.shooter, sh.yaw, sh.pitch + recoil * 0.02);
      wantLook.copy(eye).addScaledVector(dir, 10);
      fov = 9;
    } else {
      // over the shoulder: own fighter in the lower foreground, enemy cover above centre
      wantPos.set(c.root.position.x - 1.35 * f, 2.35, c.root.position.z - 3.6 * f);
      wantLook.set(0, 0.55, c.root.position.z + 7.5 * f);
      fov = 46;
    }
  }

  scopeAmt += ((scoped ? 1 : 0) - scopeAmt) * (1 - Math.exp(-dt * 25));
  const snap = scoped || scopeAmt > 0.5;
  camPos.lerp(wantPos, snap ? 1 - Math.exp(-dt * 30) : k);
  camLook.lerp(wantLook, snap ? 1 - Math.exp(-dt * 30) : k);
  camera.position.copy(camPos);
  if (shake > 0) {
    camera.position.x += (Math.random() - 0.5) * shake * (scoped ? 0.03 : 0.25);
    camera.position.y += (Math.random() - 0.5) * shake * (scoped ? 0.03 : 0.25);
  }
  camera.lookAt(camLook);
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * (scoped ? 30 : 10)));
  camera.updateProjectionMatrix();
  hud.scope(scopeAmt > 0.6);
  // hide your own model while looking down the scope
  world.chars[game.shooter].root.visible = !(scopeAmt > 0.6);
  world.chars[game.defender].root.visible = true;
}

function updateLasers() {
  const live = game.phase === "turn";
  for (const s of [0, 1] as const) {
    const p = game.players[s];
    const scopedSelf = scopeAmt > 0.6 && s === game.shooter;
    if (live && s === game.shooter && p.aiming && !scopedSelf) {
      const tr = game.trace(s);
      fx.setLaser(s, world.chars[s].muzzle.getWorldPosition(new THREE.Vector3()), tr.point);
    } else fx.setLaser(s, null);
  }
}

// ---------- loop ----------
let last = performance.now();
let lastPeek: [boolean, boolean] = [false, false];
let lastTick = 99;
function frame(now: number) {
  const dtMs = now - last;
  last = now;
  const dt = Math.min(0.05, dtMs / 1000);
  debug.frame(dtMs);

  applyInputs();
  game.paused = game.inMatch && game.phase !== "matchEnd" && [0, 1].some((i) => boundAtStart[i] && !net.pads[padFor[i]!].connected);
  game.update(dt);
  if (game.paused) hud.overlay("Paused", "a phone disconnected · reopen the controller page to resume");
  else if (game.phase !== "matchEnd" && game.inMatch) hud.overlay(null);

  for (const s of [0, 1] as const) {
    const peeking = game.players[s].exposure > 0.5;
    if (peeking && !lastPeek[s]) sfx.peek();
    lastPeek[s] = peeking;
  }
  if (game.phase === "turn") {
    const sec = Math.ceil(game.timeLeft);
    if (sec !== lastTick && sec <= 3 && sec > 0) sfx.tick();
    lastTick = sec;
  }

  for (const c of world.chars) c.update(dt, game.time);
  recoil = Math.max(0, recoil - dt * 6);
  shake = Math.max(0, shake - dt * 1.5);
  fx.update(dt);
  updateCamera(dt, now / 1000);
  for (const c of world.chars) c.syncSprite(camera, now / 1000, dt);
  updateLasers();

  if (game.inMatch) hud.update(game, focusSlot());
  else {
    void hud.setCode(net.code, controllerOrigin, joinExtra);
    hud.lobbySlots(
      net.pads.map((p) => ({ connected: p.connected, name: p.name })),
      DIFF_NAMES[difficulty]!,
      net.connected ? `${net.transport === "supabase" ? "online" : "relay connected"} · room ${net.code}` : "connecting…",
    );
  }
  pushViews();

  renderer.render(world.scene, camera);
  debug.draw(net, renderer, `phase ${game.phase}  shooter P${game.shooter + 1}  ammo ${game.ammo}  t ${game.timeLeft.toFixed(2)}`);
  requestAnimationFrame(frame);
}
hud.setLobby(true);
requestAnimationFrame(frame);

// test / console hook: `step(n)` advances the simulation n fixed 60 Hz ticks without rendering
function step(n: number, beforeTick?: () => void) {
  for (let i = 0; i < n; i++) {
    applyInputs();
    beforeTick?.();
    game.update(1 / 60);
    for (const c of world.chars) c.update(1 / 60, game.time);
  }
}
(window as any).__hh = { game, net, world, start, toLobby, kbHeld, mouseAim, step };
