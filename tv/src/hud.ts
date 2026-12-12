import QRCode from "qrcode";
import type { Game } from "./game.ts";
import { BASE_AMMO, MAX_HP, ROUNDS_TO_WIN } from "./game.ts";
import type { Slot } from "../../shared/protocol.ts";

const $ = (id: string) => document.getElementById(id)!;

export class Hud {
  private lastCode = "";
  private plates = [$("plate0"), $("plate1")];
  private lastHp = [MAX_HP, MAX_HP];

  setLobby(on: boolean) {
    $("lobby").classList.toggle("off", !on);
    $("hud").classList.toggle("on", !on);
  }

  async setCode(code: string, controllerOrigin: string, extra = "") {
    if (code === this.lastCode) return;
    this.lastCode = code;
    $("code").textContent = code || "····";
    if (!code) return;
    const base = controllerOrigin.replace(/\/$/, "");
    const url = `${base}${base.endsWith(".html") ? "" : "/"}?c=${code}${extra}`;
    $("join-url").textContent = url;
    await QRCode.toCanvas($("qr") as HTMLCanvasElement, url, { margin: 1, width: 360, color: { dark: "#111111", light: "#ffffff" } });
  }

  lobbySlots(slots: { connected: boolean; name: string }[], diffName: string, netText: string) {
    slots.forEach((s, i) => {
      const el = $(`slot${i}`);
      el.classList.toggle("on", s.connected);
      el.querySelector("span")!.textContent = s.connected ? `${s.name} · ready` : "Scan to join";
    });
    $("diff").textContent = diffName;
    $("net-status").textContent = netText;
  }

  update(g: Game, focus: Slot) {
    for (const p of g.players) {
      const el = this.plates[p.slot]!;
      el.style.setProperty("--c", p.color);
      const img = el.querySelector("img")!;
      if (p.portrait && !img.src.endsWith(p.portrait)) img.src = p.portrait;
      el.querySelector(".name")!.textContent = p.name;
      const frac = Math.max(0, p.hp / MAX_HP);
      const fill = el.querySelector<HTMLElement>(".fill")!;
      fill.style.transform = `scaleX(${frac})`;
      fill.style.background = frac > 0.5 ? "#3fd46f" : frac > 0.25 ? "#f0b429" : "#ff4040";
      el.querySelector(".num")!.textContent = String(Math.ceil(p.hp));
      const pips = el.querySelector(".pips")!;
      if (pips.childElementCount !== ROUNDS_TO_WIN) pips.innerHTML = '<i class="pip"></i>'.repeat(ROUNDS_TO_WIN);
      [...pips.children].forEach((c, i) => c.classList.toggle("won", i < p.rounds));
      if (p.hp < this.lastHp[p.slot]!) {
        el.classList.remove("hit");
        void el.offsetWidth;
        el.classList.add("hit");
      }
      this.lastHp[p.slot] = p.hp;
    }

    const sh = g.players[g.shooter];
    const df = g.players[g.defender];
    const banner = $("banner");
    const sub = $("sub");
    let text = "";
    let subText = "";
    let danger = false;
    let big = false;
    switch (g.phase) {
      case "roundIntro":
        text = `Round ${g.round}`;
        subText = `${g.players[0].rounds} – ${g.players[1].rounds}`;
        big = true;
        break;
      case "intro":
      case "turn":
      case "post":
        if (focus === g.shooter) {
          text = "Enemy is hiding";
          subText = `${sh.name} shoots · ${df.name} hides`;
        } else {
          text = "Enemy is shooting";
          subText = df.exposure > 0.5 ? "you're exposed!" : "hold to peek · stay down to hide";
          danger = true;
        }
        if (g.phase === "post" && g.timeLeft <= 0 && df.hp > 0) subText = "time!";
        break;
      case "roundEnd":
        text = `${sh.name} takes round ${g.round}`;
        subText = `${g.players[0].rounds} – ${g.players[1].rounds}`;
        break;
    }
    banner.textContent = text;
    banner.style.visibility = text ? "visible" : "hidden";
    banner.classList.toggle("danger", danger);
    banner.classList.toggle("big", big);
    sub.textContent = subText;

    const showTurn = g.phase === "turn" || g.phase === "intro";
    const timer = $("timer");
    timer.style.visibility = showTurn ? "visible" : "hidden";
    const tl = g.phase === "intro" ? 5 : g.timeLeft;
    timer.querySelector("span")!.textContent = String(Math.ceil(tl));
    (timer.querySelector(".fg") as SVGCircleElement).style.strokeDashoffset = String(106.8 * (1 - tl / 5));
    timer.classList.toggle("low", tl < 1.5);

    const ammo = $("ammo");
    ammo.style.visibility = showTurn || g.phase === "post" ? "visible" : "hidden";
    const total = Math.max(BASE_AMMO, g.turnAmmo);
    const key = `${g.ammo}/${total}`;
    if (ammo.dataset["k"] !== key) {
      ammo.dataset["k"] = key;
      ammo.innerHTML = Array.from({ length: total }, (_, i) =>
        i < g.ammo ? `<i class="bullet${i >= BASE_AMMO ? " bonus" : ""}"></i>` : '<i class="bullet spent"></i>',
      ).join("");
    }
  }

  scope(on: boolean) {
    $("scope").classList.toggle("on", on);
  }

  damageFlash() {
    const v = $("vignette");
    v.style.transition = "none";
    v.style.opacity = "1";
    requestAnimationFrame(() => {
      v.style.transition = "opacity 0.6s";
      v.style.opacity = "0";
    });
  }

  pop(text: string, cls = "") {
    const el = document.createElement("div");
    el.className = `pop ${cls}`;
    el.textContent = text;
    $("popups").appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  overlay(big: string | null, small = "", color = "#fff") {
    const o = $("overlay");
    o.classList.toggle("on", !!big);
    if (!big) return;
    const b = o.querySelector<HTMLElement>(".big")!;
    b.textContent = big;
    b.style.color = color;
    o.querySelector(".small")!.textContent = small;
  }
}
