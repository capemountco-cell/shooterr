// Phone-first online play: random matchmaking with one-tap Skip, private friend
// codes, an avatar picker, and the full 3D match on the phone itself.
//
// Netcode: the two phones meet on a Supabase broadcast channel. The player with
// the lower matchmaking id hosts: their phone runs the real Game (rules, hit
// detection). The other phone runs the same Game as a replica: it sends its
// input, mirrors the host's snapshots and shot events, and predicts its own
// peek so the button feels instant.
import "../style.css";
import "./online.css";
import * as THREE from "three";
import type { Slot } from "../../../shared/protocol.ts";
import { CODE_ALPHABET } from "../../../shared/protocol.ts";
import { buildWorld } from "../world.ts";
import { Fx } from "../fx.ts";
import { Game, type HitKind, type Profile, type ShotEvent, type Snapshot } from "../game.ts";
import { Hud } from "../hud.ts";
import { CameraRig } from "../camera.ts";
import { sfx, unlockAudio } from "../audio.ts";
import { MotionAim } from "../../../controller/src/motion.ts";
import { GUN_POSE, loadStance, saveStance } from "../../../shared/stance.ts";
import { Matchmaker } from "./matchmaker.ts";
import { MatchLink } from "./link.ts";
import { COLORS, LOOKS, cleanName, cleanProfile, loadProfile, lookLabel, portrait, saveProfile } from "./profile.ts";
import { preventZoom } from "../../../shared/no-zoom.ts";

preventZoom();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const BASE = import.meta.env.BASE_URL;
const params = new URLSearchParams(location.search);
const lowQ = params.get("q") === "low";

// ---------- profile ----------
let me: Profile = loadProfile();
($("logo") as HTMLImageElement).src = `${BASE}art/logo.webp`;

function renderMe() {
  document.querySelectorAll<HTMLElement>("[data-me-color]").forEach((el) => el.style.setProperty("--c", me.color));
  document.querySelectorAll<HTMLImageElement>("[data-me-img]").forEach((el) => (el.src = portrait(me.look)));
  document.querySelectorAll<HTMLElement>("[data-me-name]").forEach((el) => (el.textContent = me.name));
  document.querySelectorAll<HTMLElement>("[data-me-look]").forEach((el) => (el.textContent = lookLabel(me.look)));
}
renderMe();

// ---------- screens ----------
type ScreenId = "home" | "search" | "matched" | "avatar" | "friend" | "game";
let screen: ScreenId = "home";
const SCREENS: Record<Exclude<ScreenId, "game">, string> = { home: "s-home", search: "s-search", matched: "s-matched", avatar: "s-avatar", friend: "s-friend" };
function show(s: ScreenId) {
  screen = s;
  for (const [k, id] of Object.entries(SCREENS)) $(id).hidden = k !== s;
  $("menus").hidden = s === "game";
  $("play").hidden = s !== "game";
  if (s === "game") requestAnimationFrame(resize);
}

let toastT: ReturnType<typeof setTimeout> | undefined;
function toast(text: string) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), 2600);
}

// ---------- avatar picker ----------
let draft: Profile = { ...me };
function renderPicker() {
  $("pick-frame").style.setProperty("--c", draft.color);
  ($("pick-img") as HTMLImageElement).src = portrait(draft.look);
  ($("pick-img") as HTMLImageElement).alt = lookLabel(draft.look);
  $("chars").innerHTML = "";
  for (const l of LOOKS) {
    const b = document.createElement("button");
    b.setAttribute("aria-pressed", String(l.look === draft.look));
    b.innerHTML = `<img src="${portrait(l.look)}" alt="" /><span>${l.label}</span>`;
    b.onclick = () => {
      // keep a custom name; swap a default one for the new character's
      if (!draft.name || LOOKS.some((x) => x.label === draft.name)) draft.name = l.label;
      draft.look = l.look;
      ($("name") as HTMLInputElement).value = draft.name;
      renderPicker();
    };
    $("chars").appendChild(b);
  }
  $("colors").innerHTML = "";
  for (const c of COLORS) {
    const b = document.createElement("button");
    b.style.background = c.hex;
    b.setAttribute("aria-label", c.name);
    b.setAttribute("aria-pressed", String(c.hex === draft.color));
    b.onclick = () => {
      draft.color = c.hex;
      renderPicker();
    };
    $("colors").appendChild(b);
  }
}
$("to-avatar").onclick = () => {
  draft = { ...me };
  ($("name") as HTMLInputElement).value = draft.name;
  renderPicker();
  show("avatar");
};
$("name").addEventListener("input", (e) => (draft.name = cleanName((e.target as HTMLInputElement).value)));
$("avatar-back").onclick = () => show("home");
$("save-avatar").onclick = () => {
  me = cleanProfile(draft);
  saveProfile(me);
  renderMe();
  show("home");
  toast("Avatar saved");
};

// ---------- 3D ----------
const canvas = $("gl") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowQ, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowQ ? 1 : 2));
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
const world = buildWorld();
const fx = new Fx(world.scene);
const game = new Game(world, fx);
const hud = new Hud();
const rig = new CameraRig(camera, world, game, hud);
function resize() {
  const st = $("stage");
  const w = st.clientWidth || window.innerWidth;
  const h = st.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe($("stage"));
window.addEventListener("resize", resize);

// ---------- matchmaking + match state ----------
type Role = "host" | "guest" | "solo";
const mm = new Matchmaker(() => me);
let link: MatchLink | null = null;
let role: Role = "solo";
let mySlot: Slot = 0;
let them: Profile = { name: "", look: "magpie", color: COLORS[1]!.hex };
let themId = "";
let friendMode = false;
let skips = 0;
let readyMe = false;
let readyThem = false;
let matchedAt = 0;
let heardAt = 0;
let begun = false;
let rematchMe = false;
let rematchThem = false;
let searchSince = 0;

mm.onCount = (n) => {
  $("online-dot").classList.toggle("on", mm.online);
  $("online-text").textContent = mm.online ? (n > 0 ? `Online · ${n} looking for a match` : "Online") : "Connecting…";
};

function closeLink(bye = true) {
  link?.close(bye);
  link = null;
}

function startSearch(kicker = "MATCHMAKING") {
  closeLink(false);
  friendMode = false;
  begun = false;
  game.toLobby();
  $("search-kicker").textContent = kicker;
  $("search-note").textContent = "Anyone online, any region. Usually a few seconds.";
  $("practice").hidden = true;
  searchSince = performance.now();
  show("search");
  mm.start();
}

$("play-online").onclick = () => {
  unlockAudio();
  motion.ensurePermission();
  startSearch();
};
$("cancel").onclick = () => {
  mm.stop();
  show("home");
};
$("practice").onclick = () => {
  mm.stop();
  startSolo();
};

mm.onFound = (f) => {
  them = f.them;
  themId = f.themId;
  role = f.host ? "host" : "guest";
  link = new MatchLink(f.room, () => ({ p: me }), onLink);
  enterMatched();
};

function enterMatched() {
  mySlot = role === "guest" ? 1 : 0;
  readyMe = readyThem = false;
  rematchMe = rematchThem = false;
  begun = false;
  matchedAt = performance.now();
  heardAt = 0;
  $("them-frame").style.setProperty("--c", them.color);
  ($("them-img") as HTMLImageElement).src = portrait(them.look);
  $("them-name").textContent = them.name;
  $("them-look").textContent = lookLabel(them.look);
  $("them-ping").textContent = "connecting…";
  $("them-ready").hidden = true;
  ($("ready") as HTMLButtonElement).disabled = false;
  $("ready").textContent = "Ready now";
  $("skip").querySelector("span")!.textContent = friendMode ? "LEAVE" : "SKIP";
  $("skip-note").textContent = friendMode
    ? "Playing a friend. Leave goes back home."
    : `Skip finds someone else instantly. ${skips ? `Skipped ${skips} so far.` : "No limit."}`;
  $("countdown").textContent = "Starting in 5";
  sfx.bonus();
  navigator.vibrate?.(30);
  show("matched");
}

const COUNTDOWN = 5;
function matchedTick(now: number) {
  if (screen !== "matched" || !link) return;
  if (link.heard && !heardAt) {
    heardAt = now;
    if (readyMe) link.send("ready", {}); // a tap before the channel was up didn't go out
  }
  if (!heardAt) {
    $("countdown").textContent = "Connecting…";
    if (now - matchedAt > 7000) {
      // they never showed up on the match channel (closed the tab, lost signal…)
      if (friendMode) {
        closeLink();
        show("home");
        toast("Your friend didn't connect");
      } else startSearch("THEY DROPPED · NEXT PLAYER");
    }
    return;
  }
  $("them-ping").textContent = link.rtt ? `${Math.round(link.rtt)} ms` : "connected";
  const left = Math.max(0, COUNTDOWN - Math.floor((now - heardAt) / 1000));
  $("countdown").textContent = left > 0 ? `Starting in ${left}` : "Starting…";
  if (role === "host" && (left === 0 || (readyMe && readyThem))) {
    link.send("go", {});
    begin();
  } else if (role === "guest" && now - heardAt > (COUNTDOWN + 5) * 1000) {
    if (friendMode) {
      closeLink();
      show("home");
      toast("Lost the connection");
    } else startSearch("THEY DROPPED · NEXT PLAYER");
  }
}

$("skip").onclick = () => {
  if (!link) return;
  link.send("skip", {});
  closeLink(false);
  if (friendMode) {
    show("home");
    return;
  }
  mm.skip(themId);
  skips++;
  startSearch("SKIPPED · NEXT PLAYER");
};
$("ready").onclick = () => {
  readyMe = true;
  link?.send("ready", {});
  ($("ready") as HTMLButtonElement).disabled = true;
  $("ready").textContent = readyThem ? "Starting…" : "Waiting for them…";
};

function onLink(ev: string, m: any) {
  switch (ev) {
    case "hi":
    case "hey":
      if (m.p) them = cleanProfile(m.p);
      if (screen === "friend" && friendWaiting) {
        // someone entered our code (we host), or we found the friend we were joining
        role = friendWaiting === "host" ? "host" : "guest";
        friendWaiting = null;
        themId = "friend";
        enterMatched();
      } else if (screen === "matched") {
        $("them-name").textContent = them.name;
      }
      break;
    case "ready":
      readyThem = true;
      $("them-ready").hidden = false;
      if (readyMe) $("ready").textContent = "Starting…";
      break;
    case "go":
      if (role !== "guest") break;
      if (begun && game.phase === "matchEnd") restartOnline();
      else begin();
      break;
    case "in":
      if (role === "host") {
        const p = game.players[1];
        p.held = m.h === 1;
        p.quiet = m.q === 1;
        p.aimX = clamp(Number(m.x) || 0, -1, 1);
        p.aimY = clamp(Number(m.y) || 0, -1, 1);
      }
      break;
    case "st":
      if (role !== "guest") break;
      if (!begun) begin();
      try {
        game.applySnapshot(m as Snapshot);
      } catch {
        /* malformed snapshot: ignore */
      }
      break;
    case "shot":
      if (role === "guest" && begun) game.applyShot(decodeShot(m));
      break;
    case "rematch":
      rematchThem = true;
      $("end-note").textContent = rematchMe ? "" : `${them.name} wants a rematch`;
      if (role === "host" && rematchMe) restartOnline();
      break;
    case "skip":
    case "bye":
      opponentLeft(ev === "skip");
      break;
  }
}

function opponentLeft(skipped: boolean) {
  closeLink(false);
  if (screen === "matched") {
    if (friendMode) {
      show("home");
      toast("Your friend left");
    } else {
      mm.skip(themId);
      startSearch(skipped ? "THEY SKIPPED · NEXT PLAYER" : "THEY LEFT · NEXT PLAYER");
    }
  } else if (screen === "game") {
    if (game.phase !== "matchEnd") game.paused = true;
    showEnd(true);
  }
}

// ---------- play a friend ----------
let friendWaiting: "host" | "join" | null = null;
let friendCode = "";
function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(b, (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join("");
}
function openFriend(join?: string) {
  mm.stop();
  closeLink();
  friendMode = true;
  friendCode = newCode();
  $("friend-code").textContent = friendCode;
  $("friend-wait").textContent = "Send this code to a friend. Waiting for them to join…";
  friendWaiting = "host";
  link = new MatchLink(`f-${friendCode}`, () => ({ p: me }), onLink);
  show("friend");
  if (join) joinFriend(join);
}
function joinFriend(code: string) {
  code = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
  if (code.length !== 4) return toast("Codes are 4 letters");
  if (code === friendCode) return toast("That's your own code");
  closeLink();
  friendWaiting = "join";
  link = new MatchLink(`f-${code}`, () => ({ p: me }), onLink);
  $("friend-wait").textContent = `Looking for ${code}…`;
  const mine = link;
  setTimeout(() => {
    if (link === mine && friendWaiting === "join") {
      toast(`No one is waiting on ${code}`);
      openFriend();
    }
  }, 8000);
}
$("to-friend").onclick = () => {
  unlockAudio();
  motion.ensurePermission();
  openFriend();
};
$("friend-back").onclick = () => {
  friendWaiting = null;
  closeLink();
  show("home");
};
$("friend-join").onclick = () => joinFriend(($("friend-input") as HTMLInputElement).value);
$("friend-share").onclick = async () => {
  const url = `${location.origin}${location.pathname}?f=${friendCode}`;
  const text = `Play me in Highrise Holdout: code ${friendCode}`;
  try {
    if (navigator.share) await navigator.share({ title: "Highrise Holdout", text, url });
    else {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    }
  } catch {
    /* share sheet dismissed */
  }
};

// ---------- the match ----------
function begin() {
  if (begun) return;
  begun = true;
  mm.stop();
  hideEnd();
  hud.overlay(null);
  hud.setLobby(false);
  game.paused = false;
  game.replica = role === "guest";
  game.localSlot = mySlot;
  const profiles: [Profile, Profile] = role === "guest" ? [them, me] : [me, them];
  game.startOnline(profiles);
  sentSnapAt = 0;
  show("game");
  requestWakeLock();
}

function restartOnline() {
  rematchMe = rematchThem = false;
  if (role === "host") link?.send("go", {});
  begun = false;
  begin();
}

function startSolo() {
  role = "solo";
  mySlot = 0;
  closeLink(false);
  begun = true;
  hideEnd();
  hud.overlay(null);
  hud.setLobby(false);
  game.paused = false;
  game.replica = false;
  game.localSlot = 0;
  world.setLook(0, me.look);
  game.startMatch("bot", 1, [me.name.toUpperCase(), ""]);
  Object.assign(game.players[0], { color: me.color, portrait: portrait(me.look) });
  show("game");
  requestWakeLock();
}

// host → guest wire format for shots
function encodeShot(e: ShotEvent) {
  const r = (v: THREE.Vector3) => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
  return { s: e.shooter, k: e.kind, d: e.damage, p: r(e.point), n: r(e.normal), kd: e.killed ? 1 : 0, bd: e.blockDestroyed ? 1 : 0, dg: e.dodged ? 1 : 0, b: e.block };
}
function decodeShot(m: any): ShotEvent {
  const v = (a: unknown) => (Array.isArray(a) ? new THREE.Vector3(Number(a[0]) || 0, Number(a[1]) || 0, Number(a[2]) || 0) : new THREE.Vector3());
  const kinds: HitKind[] = ["head", "body", "cover", "miss"];
  return {
    shooter: m.s === 1 ? 1 : 0,
    kind: kinds.includes(m.k) ? m.k : "miss",
    damage: Number(m.d) || 0,
    point: v(m.p),
    normal: v(m.n),
    killed: m.kd === 1,
    blockDestroyed: m.bd === 1,
    dodged: m.dg === 1,
    block: Number(m.b) || -1,
  };
}

game.events.onShot = (e) => {
  if (role === "host") link?.send("shot", encodeShot(e));
  sfx.shot();
  rig.recoil = 1;
  world.chars[e.shooter].recoil();
  rig.shake = Math.max(rig.shake, 0.15);
  const victim = (1 - e.shooter) as Slot;
  if (e.shooter === mySlot) navigator.vibrate?.(25);
  if (e.kind === "head" || e.kind === "body") {
    e.kind === "head" ? sfx.head() : sfx.hit();
    hud.pop(e.kind === "head" ? "HEADSHOT!" : `-${e.damage}`, e.kind === "head" ? "" : "red");
    if (victim === mySlot) {
      hud.damageFlash();
      navigator.vibrate?.(e.kind === "head" ? [120, 50, 200] : [90, 40, 90]);
    }
    rig.shake = 0.35;
  } else if (e.kind === "cover") {
    sfx.chip();
    if (e.blockDestroyed) hud.pop("COVER BROKEN", "small");
  }
  if (e.killed) setTimeout(() => sfx.win(), 400);
};
game.events.onBonus = (slot) => {
  sfx.bonus();
  hud.pop(slot === mySlot ? "+1 BULLET" : `${game.players[slot].name}: +1 BULLET`, "small");
  if (slot === mySlot) navigator.vibrate?.([20, 30, 20]);
};
game.events.onPhase = (p) => {
  if (p === "turn") sfx.tick();
  if (p === "roundIntro") hideEnd();
  if (p === "matchEnd") showEnd(false);
};

function showEnd(left: boolean) {
  const won = game.winner === mySlot;
  $("end-kicker").textContent = left ? "MATCH OVER" : `${game.players[0].rounds} – ${game.players[1].rounds}`;
  $("end-title").textContent = left ? `${them.name} left` : won ? "You win!" : "You lose";
  $("end-score").textContent = left ? "" : won ? "Nice shooting." : "Run it back?";
  $("rematch").hidden = left;
  ($("rematch") as HTMLButtonElement).disabled = false;
  $("rematch").textContent = role === "solo" ? "Play again" : "Rematch";
  $("next").lastChild!.textContent = role === "solo" || friendMode ? " Find an opponent" : " New opponent";
  $("end-note").textContent = rematchThem ? `${them.name} wants a rematch` : "";
  // give the winner's pose a moment on screen
  setTimeout(() => (($("end").hidden = false), void 0), left ? 0 : 1200);
}
function hideEnd() {
  $("end").hidden = true;
}

$("rematch").onclick = () => {
  if (role === "solo") return startSolo();
  rematchMe = true;
  link?.send("rematch", {});
  ($("rematch") as HTMLButtonElement).disabled = true;
  $("end-note").textContent = rematchThem ? "Starting…" : `Waiting for ${them.name}…`;
  if (role === "host" && rematchThem) restartOnline();
};
function leaveMatch() {
  if (link) {
    link.send("skip", {});
    closeLink(false);
    if (themId && themId !== "friend") mm.skip(themId);
  }
  game.toLobby();
  begun = false;
  hideEnd();
  hud.overlay(null);
}
$("next").onclick = () => {
  leaveMatch();
  startSearch("NEXT PLAYER");
};
$("home-from-end").onclick = () => {
  leaveMatch();
  show("home");
};
$("quit").onclick = () => {
  if (game.phase !== "matchEnd" && !confirm("Leave this match?")) return;
  leaveMatch();
  show("home");
};

// ---------- touch controls ----------
const motion = new MotionAim();
motion.sensitivity = Number(localStorage.getItem("hh:sens") ?? "1");
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const peek = $("peek") as HTMLButtonElement;
let held = false;
let dragStart: { x: number; y: number } | null = null;
let drag = { x: 0, y: 0 };
let kbHeld = false;

// Raise to peek (same setting as the TV controller): raise the phone to stand up
// and aim, lower it to duck, tap anywhere to fire.
let ctlMode: "raise" | "button" = localStorage.getItem("hh:ctl") === "raise" ? "raise" : "button";
const stance = loadStance();
const raiseOn = () => ctlMode === "raise" && motion.state === "on" && motion.hasTilt;
let raisedHeld = false;
let quiet = false;
let fireGapUntil = 0;
function updateStance(now: number) {
  if (!raiseOn() || screen !== "game") {
    raisedHeld = false;
    return;
  }
  const was = stance.raised;
  const up = stance.update(motion.up);
  if (up && !was) {
    motion.recenter();
    navigator.vibrate?.(12);
  }
  const live = game.phase === "turn" || game.phase === "intro";
  const want = up && live && now >= fireGapUntil;
  if (want !== raisedHeld) {
    raisedHeld = want;
    quiet = !up; // lowering ducks, never fires
    sendInput(true);
  }
}
function tapFire(e: PointerEvent) {
  if (!raiseOn()) return false;
  e.preventDefault();
  unlockAudio();
  if (game.shooter === mySlot && raisedHeld) {
    fireGapUntil = performance.now() + 280;
    raisedHeld = false;
    quiet = false;
    navigator.vibrate?.(20);
    sendInput(true);
  }
  return true;
}
$("stage").addEventListener("pointerdown", (e) => {
  if ((e.target as HTMLElement).closest("button")) return;
  tapFire(e);
});
function setCtl(m: "raise" | "button") {
  ctlMode = m;
  localStorage.setItem("hh:ctl", m);
  if (m === "raise") motion.ensurePermission();
  renderCtl();
}
function renderCtl() {
  $("ctl-raise").setAttribute("aria-pressed", String(ctlMode === "raise"));
  $("ctl-button").setAttribute("aria-pressed", String(ctlMode === "button"));
  $("pose-row").hidden = ctlMode !== "raise";
  $("ctl-note").textContent =
    ctlMode === "raise"
      ? "Hold your phone like a gun to stand up and aim, point it down to duck, tap to fire."
      : "Hold your phone like a gun, thumb on the button: hold to peek and aim, let go to fire.";
}
$("ctl-raise").onclick = () => setCtl("raise");
let posing = false;
$("set-pose").onclick = async () => {
  await motion.ensurePermission();
  if (posing || motion.state !== "on") return toast("Allow motion first");
  posing = true;
  for (const n of [3, 2, 1]) {
    $("set-pose").textContent = `Hold your aim… ${n}`;
    await new Promise((r) => setTimeout(r, 700));
  }
  stance.setPose(motion.up);
  saveStance(stance);
  posing = false;
  $("set-pose").textContent = "Set my aim pose";
  toast("Aim pose saved");
};
$("reset-pose").onclick = () => {
  stance.setPose(GUN_POSE);
  saveStance(stance);
  toast("Back to the gun grip");
};
$("ctl-button").onclick = () => setCtl("button");
renderCtl();

peek.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  unlockAudio();
  motion.ensurePermission();
  if (tapFire(e)) return;
  if (held) return;
  peek.setPointerCapture(e.pointerId);
  held = true;
  dragStart = { x: e.clientX, y: e.clientY };
  drag = { x: 0, y: 0 };
  motion.recenter();
  peek.classList.add("held");
  navigator.vibrate?.(8);
  sendInput(true);
});
peek.addEventListener("pointermove", (e) => {
  if (!held || !dragStart) return;
  const w = Math.min(window.innerWidth, 500);
  drag = { x: (e.clientX - dragStart.x) / (w * 0.4), y: -(e.clientY - dragStart.y) / (w * 0.4) };
});
const release = () => {
  if (!held) return;
  held = false;
  dragStart = null;
  peek.classList.remove("held");
  sendInput(true);
  drag = { x: 0, y: 0 };
  motion.recenter();
};
peek.addEventListener("pointerup", release);
peek.addEventListener("pointercancel", release);
peek.addEventListener("lostpointercapture", release);
peek.addEventListener("contextmenu", (e) => e.preventDefault());
// desktop testing: Space to peek, mouse drag on the button to aim
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && screen === "game" && !e.repeat) {
    kbHeld = true;
    e.preventDefault();
    sendInput(true);
  }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") {
    kbHeld = false;
    sendInput(true);
  }
});

function localAim() {
  const m = motion.offset();
  return { h: raiseOn() && screen === "game" ? raisedHeld || kbHeld : held || kbHeld, x: clamp(m.x + drag.x, -1, 1), y: clamp(m.y + drag.y, -1, 1) };
}

let lastIn = { h: false, x: 9, y: 9, at: 0 };
function sendInput(force = false) {
  if (role !== "guest" || !link || !begun) return;
  const a = localAim();
  const now = performance.now();
  const changed = a.h !== lastIn.h || Math.abs(a.x - lastIn.x) > 0.004 || Math.abs(a.y - lastIn.y) > 0.004;
  if (!force && (!changed ? now - lastIn.at < 250 : now - lastIn.at < 50)) return;
  link.send("in", { h: a.h ? 1 : 0, x: +a.x.toFixed(3), y: +a.y.toFixed(3), ...(!a.h && quiet ? { q: 1 } : {}) });
  lastIn = { ...a, at: now };
}

let wakeLock: { release(): Promise<void> } | null = null;
async function requestWakeLock() {
  if (wakeLock) return;
  try {
    wakeLock = await (navigator as any).wakeLock?.request("screen");
    (wakeLock as any)?.addEventListener?.("release", () => (wakeLock = null));
  } catch {
    /* not supported */
  }
}

function updatePeekButton() {
  const live = game.phase === "turn" || game.phase === "intro";
  const shooting = live && game.shooter === mySlot;
  const hiding = live && game.shooter !== mySlot;
  peek.classList.toggle("shoot", shooting);
  peek.classList.toggle("hide", hiding);
  const me = game.players[mySlot];
  let label = "WAIT";
  let hint = "";
  peek.classList.toggle("held", raiseOn() ? raisedHeld : held);
  if (raiseOn() && shooting) {
    label = game.ammo <= 0 ? "OUT OF AMMO" : me.aiming ? "TAP TO FIRE" : "POINT TO AIM";
    hint = me.aiming ? "move the phone to aim · point down to duck" : "hold your phone out like a gun";
  } else if (raiseOn() && hiding) {
    label = raisedHeld ? "PEEKING!" : "DUCKED";
    hint = raisedHeld ? "point it down to duck" : "point it up to peek and bait a shot (+1 bullet)";
  } else if (shooting) {
    label = game.ammo <= 0 ? "OUT OF AMMO" : me.aiming ? "RELEASE TO FIRE" : "HOLD TO AIM";
    hint = me.aiming ? "drag or turn the phone to aim" : `${game.ammo} shot${game.ammo === 1 ? "" : "s"} left`;
  } else if (hiding) {
    label = held ? "PEEKING!" : "STAY DOWN";
    hint = held ? "let go to duck" : "hold to peek and bait a shot (+1 bullet)";
  } else if (game.phase === "roundIntro") label = `ROUND ${game.round}`;
  if ($("peek-label").textContent !== label) $("peek-label").textContent = label;
  if ($("peek-hint").textContent !== hint) $("peek-hint").textContent = hint;
}

// ---------- loop ----------
let last = performance.now();
let sentSnapAt = 0;
let lastPeek = false;
let lastTick = 99;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  matchedTick(now);

  if (screen === "game" && game.inMatch) {
    updateStance(now);
    // local input drives my fighter
    const a = localAim();
    const p = game.players[mySlot];
    p.held = a.h;
    p.quiet = !a.h && quiet;
    p.aimX = a.x;
    p.aimY = a.y;
    sendInput();

    // the opponent's silence: pause (host) and flag lag; give up after a while
    const silent = link ? now - link.lastHeard : 0;
    if (role !== "solo") {
      $("lag").hidden = silent < 1200;
      $("lag").textContent = silent > 3000 ? "opponent not responding…" : `${Math.round(link?.rtt ?? 0)} ms · lag`;
      if (role === "host") game.paused = game.phase !== "matchEnd" && (silent > 2500 || !link);
      if (silent > 12_000 && link) opponentLeft(false);
    } else $("lag").hidden = true;

    game.update(dt);
    if (role === "host" && link && now - sentSnapAt > 80) {
      sentSnapAt = now;
      link.send("st", game.snapshot());
    }

    const peeking = p.exposure > 0.5;
    if (peeking && !lastPeek) sfx.peek();
    lastPeek = peeking;
    if (game.phase === "turn") {
      const sec = Math.ceil(game.timeLeft);
      if (sec !== lastTick && sec <= 3 && sec > 0) sfx.tick();
      lastTick = sec;
    }
    updatePeekButton();
  }

  if (screen === "game") {
    for (const c of world.chars) c.update(dt, game.time);
    fx.update(dt);
    rig.update(dt, now / 1000, mySlot);
    for (const c of world.chars) c.syncSprite(camera, now / 1000, dt);
    updateLasers();
    if (game.inMatch) hud.update(game, mySlot);
    renderer.render(world.scene, camera);
  }
  if (screen === "search") {
    const waited = now - searchSince;
    $("practice").hidden = waited < 10_000;
    if (waited > 10_000) $("search-note").textContent = "Quiet right now. Keep searching, or practise against the bot.";
  }
  requestAnimationFrame(frame);
}

function updateLasers() {
  const live = game.phase === "turn";
  for (const s of [0, 1] as const) {
    const p = game.players[s];
    const scopedSelf = rig.scopeAmt > 0.6 && s === game.shooter;
    if (live && s === game.shooter && p.aiming && !scopedSelf) {
      const tr = game.trace(s);
      fx.setLaser(s, world.chars[s].muzzle.getWorldPosition(new THREE.Vector3()), tr.point);
    } else fx.setLaser(s, null);
  }
}

hud.setLobby(false);
show("home");
requestAnimationFrame(frame);
const fJoin = params.get("f");
if (fJoin) openFriend(fJoin);
window.addEventListener("pagehide", () => closeLink());

// test hook
(window as any).__hho = { game, mm, get link() { return link; }, get screen() { return screen; }, get role() { return role; }, get them() { return them; }, get me() { return me; } };
