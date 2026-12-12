import "./style.css";
import { RelayClient, relayUrl } from "../../shared/relay-client.ts";
import { RealtimeCtrl, useRealtime } from "../../shared/rt-transport.ts";
import type { CtrlMsg, CtrlToServer, CtrlView, ServerToCtrl, Slot } from "../../shared/protocol.ts";
import { MotionAim } from "./motion.ts";
import { preventZoom } from "../../shared/no-zoom.ts";

preventZoom();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const screens = ["join", "lobby", "game", "over"] as const;
type ScreenId = (typeof screens)[number];

// ---------- state ----------
const params = new URLSearchParams(location.search);
let code = (params.get("c") ?? "").toUpperCase();
let name = localStorage.getItem("hh:name") ?? "";
let slot: Slot | null = null;
let view: CtrlView | null = null;
let tvUp = false;
let joining = false;

const motion = new MotionAim();
motion.sensitivity = Number(localStorage.getItem("hh:sens") ?? "1");

// ---------- network ----------
const RT = useRealtime();
const handlers = {
  onOpen: () => {
    if (code) join();
    render();
  },
  onMessage: onServer,
  onClose: () => {
    tvUp = false;
    render();
  },
};
const net: { send(m: CtrlToServer): void; connected: boolean; rtt: number } = RT
  ? new RealtimeCtrl(handlers)
  : new RelayClient<CtrlToServer, ServerToCtrl>(relayUrl(), handlers);
// Realtime is metered per message: cap aim updates at ~30 Hz there (the relay takes every frame).
const MIN_INPUT_GAP = RT ? 33 : 0;

function join() {
  if (!code) return;
  joining = true;
  const pid = localStorage.getItem(`hh:pid:${code}`) ?? undefined;
  net.send({ t: "join", code, pid, name: name || undefined });
}

function sendC(m: CtrlMsg) {
  net.send({ t: "c", m });
}

function onServer(msg: ServerToCtrl) {
  switch (msg.t) {
    case "joined":
      joining = false;
      code = msg.code;
      slot = msg.slot;
      localStorage.setItem(`hh:pid:${code}`, msg.pid);
      history.replaceState(null, "", `?c=${code}`);
      break;
    case "tv":
      tvUp = msg.up;
      break;
    case "err":
      joining = false;
      if (msg.reason === "no-room") {
        $("join-err").textContent = `No room "${code}". Check the code on the TV.`;
        code = "";
        slot = null;
        history.replaceState(null, "", location.pathname);
      } else if (msg.reason === "full") {
        $("join-err").textContent = "That room already has two players.";
        code = "";
        slot = null;
      }
      break;
    case "v": {
      const m = msg.m;
      if (m.k === "ping") sendC({ k: "pong", id: m.id, ct: performance.now() });
      else if (m.k === "buzz") navigator.vibrate?.(m.p);
      else if (m.k === "view") {
        const prevRole = view?.role;
        view = m.v;
        if (prevRole !== view.role && view.role === "wait" && held) release();
      }
      break;
    }
  }
  render();
}

// ---------- input ----------
const fireBtn = $<HTMLButtonElement>("fire");
let held = false;
let seq = 0;
let dragStart: { x: number; y: number } | null = null;
let drag = { x: 0, y: 0 };
let aim = { x: 0, y: 0 };
let lastSent = { h: -1, x: 9, y: 9, at: 0 };

function computeAim() {
  const m = motion.offset();
  const x = clamp(m.x + drag.x, -1, 1);
  const y = clamp(m.y + drag.y, -1, 1);
  aim = { x, y };
}

function sendInput(force = false) {
  computeAim();
  const h = held ? 1 : 0;
  const now = performance.now();
  const changed = h !== lastSent.h || Math.abs(aim.x - lastSent.x) > 0.002 || Math.abs(aim.y - lastSent.y) > 0.002;
  // keepalive every 500 ms so the TV can show input rate/latency even when idle
  if (!force && !changed && now - lastSent.at < 500) return;
  if (!force && now - lastSent.at < MIN_INPUT_GAP) return;
  const x = Math.round(aim.x * 1000) / 1000;
  const y = Math.round(aim.y * 1000) / 1000;
  sendC({ k: "in", s: ++seq, h, x, y, ct: now });
  lastSent = { h, x, y, at: now };
}

function press(e: PointerEvent) {
  e.preventDefault();
  if (held) return;
  motion.ensurePermission(); // first touch doubles as the iOS permission gesture
  requestWakeLock();
  fireBtn.setPointerCapture(e.pointerId);
  held = true;
  dragStart = { x: e.clientX, y: e.clientY };
  drag = { x: 0, y: 0 };
  motion.recenter();
  fireBtn.classList.add("held");
  sendInput(true);
}
function move(e: PointerEvent) {
  if (!held || !dragStart) return;
  const w = Math.min(window.innerWidth, 500);
  drag = { x: (e.clientX - dragStart.x) / (w * 0.4), y: -(e.clientY - dragStart.y) / (w * 0.4) };
}
function release() {
  if (!held) return;
  held = false;
  dragStart = null;
  fireBtn.classList.remove("held");
  sendInput(true); // fire uses the aim of this final sample
  drag = { x: 0, y: 0 };
  motion.recenter();
}
fireBtn.addEventListener("pointerdown", press);
fireBtn.addEventListener("pointermove", move);
fireBtn.addEventListener("pointerup", release);
fireBtn.addEventListener("pointercancel", release);
fireBtn.addEventListener("lostpointercapture", release);
fireBtn.addEventListener("contextmenu", (e) => e.preventDefault());

function loop() {
  if (slot !== null && net.connected) sendInput();
  if (view?.screen === "game") {
    const dot = $("pad-dot");
    dot.style.left = `${50 + aim.x * 45}%`;
    dot.style.top = `${50 - aim.y * 45}%`;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---------- lobby / buttons ----------
const codeInput = $<HTMLInputElement>("code");
const nameInput = $<HTMLInputElement>("name");
codeInput.value = code;
nameInput.value = name;
$("join").addEventListener("click", () => {
  code = codeInput.value.trim().toUpperCase();
  name = nameInput.value.trim();
  localStorage.setItem("hh:name", name);
  $("join-err").textContent = code.length === 4 ? "" : "Enter the 4-character code shown on the TV.";
  if (code.length === 4) join();
  motion.ensurePermission();
});
codeInput.addEventListener("input", () => (codeInput.value = codeInput.value.toUpperCase()));
$("m-1v1").addEventListener("click", () => sendC({ k: "cmd", c: "start1v1" }));
document.querySelectorAll<HTMLButtonElement>(".btn.bot").forEach((b) =>
  b.addEventListener("click", () => sendC({ k: "cmd", c: "startBot", d: Number(b.dataset["d"]) as 0 | 1 | 2 })),
);
$("rematch").addEventListener("click", () => sendC({ k: "cmd", c: "rematch" }));
$("to-lobby").addEventListener("click", () => sendC({ k: "cmd", c: "lobby" }));
$("motion").addEventListener("click", async () => {
  await motion.ensurePermission();
  render();
});
const sens = $<HTMLInputElement>("sens");
sens.value = String(motion.sensitivity);
sens.addEventListener("input", () => {
  motion.sensitivity = Number(sens.value);
  localStorage.setItem("hh:sens", sens.value);
});

// ---------- render ----------
function show(id: ScreenId) {
  for (const s of screens) $(`s-${s}`).classList.toggle("on", s === id);
}

let toastTimer = 0;
function toast(s: string) {
  const t = $("toast");
  t.textContent = s;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove("on"), 2500);
}

function render() {
  $("dot").classList.toggle("on", net.connected && tvUp);
  $("room").textContent = slot !== null ? code : "----";
  $("ping").textContent = net.connected ? `${Math.round(net.rtt)} ms` : "offline";
  $("who").textContent = view ? view.name : "";
  document.documentElement.style.setProperty("--me", view?.color ?? "#ff5a4e");

  if (slot === null || joining) {
    show("join");
    return;
  }
  const v = view;
  if (!v || v.screen === "lobby") {
    show("lobby");
    $("me-name").textContent = v?.name ?? `P${slot + 1}`;
    $("me-sub").textContent = tvUp ? `Player ${slot + 1} · connected` : "TV disconnected…";
    const portrait = $<HTMLImageElement>("me-portrait");
    const src = `${import.meta.env.BASE_URL}art/portrait-${slot === 0 ? "a" : "b"}.webp`;
    if (!portrait.src.endsWith(src)) portrait.src = src;
    const host = v?.host ?? slot === 0;
    $("host-controls").style.display = host ? "flex" : "none";
    $("host-controls").style.flexDirection = "column";
    $("host-controls").style.gap = "10px";
    $("guest-wait").style.display = host ? "none" : "block";
    $<HTMLButtonElement>("m-1v1").disabled = !(v?.canStart1v1 ?? false);
    $<HTMLButtonElement>("m-1v1").textContent = v?.canStart1v1 ? "1 v 1 · start" : "1 v 1 · waiting for P2 to join";
    $("motion-note").textContent = motion.status();
    $<HTMLButtonElement>("motion").style.display = motion.state === "on" ? "none" : "block";
    return;
  }
  if (v.screen === "game") {
    show("game");
    $("hp-fill").style.transform = `scaleX(${Math.max(0, v.hp / v.maxHp)})`;
    $("hp-fill").style.background = v.hp / v.maxHp > 0.35 ? "var(--ok)" : "var(--danger)";
    $("hp-txt").textContent = `${v.name} · ${Math.max(0, Math.ceil(v.hp))} HP`;
    $("rounds").textContent = `Rounds ${v.rounds[0]}–${v.rounds[1]}`;
    $("ammo").textContent = v.role === "shoot" ? "●".repeat(v.ammo) + "○".repeat(Math.max(0, 3 - v.ammo)) : "";
    $("timer").textContent = v.timeLeft > 0 ? `${v.timeLeft.toFixed(1)}s` : "";
    $("banner").textContent = v.banner;
    fireBtn.className = `fire ${v.role}${held ? " held" : ""}`;
    $("fire-label").textContent =
      v.role === "shoot" ? (held ? "RELEASE TO FIRE" : "HOLD TO AIM") : v.role === "hide" ? (held ? "PEEKING!" : "HOLD TO PEEK") : "WAIT";
    $("pad").style.visibility = v.role === "shoot" ? "visible" : "hidden";
    return;
  }
  show("over");
  $("over-title").textContent = v.won ? "VICTORY" : "DEFEAT";
  $("over-sub").textContent = `Rounds ${v.rounds[0]}–${v.rounds[1]}`;
  $("rematch").style.display = v.host ? "block" : "none";
  $("to-lobby").style.display = v.host ? "block" : "none";
}
setInterval(render, 250);
render();

// ---------- misc ----------
let wakeLock: { release(): Promise<void> } | null = null;
async function requestWakeLock() {
  if (wakeLock) return;
  try {
    wakeLock = await (navigator as any).wakeLock?.request("screen");
    (wakeLock as any)?.addEventListener?.("release", () => (wakeLock = null));
  } catch {
    /* not supported, fine */
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") release();
});
motion.onChange = (s) => {
  if (s === "denied") toast("Motion denied – drag your thumb to aim");
  render();
};

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}
