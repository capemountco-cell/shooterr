import * as THREE from "three";
import type { Difficulty, Slot } from "../../shared/protocol.ts";
import type { World } from "./world.ts";
import type { Fx } from "./fx.ts";
import { Bot } from "./bot.ts";

// The TV is authoritative: all rules, hit detection and timing live here.

export const MAX_HP = 100;
export const BASE_AMMO = 3;
export const MAX_BONUS = 2;
export const TURN_TIME = 5;
export const ROUNDS_TO_WIN = 3; // best of 5
export const DMG_BODY = 20;
export const DMG_HEAD = 50;
export const MIN_AIM_TIME = 0.15; // must be peeked this long before a release fires
export const REPEEK_COOLDOWN = 0.22;
export const YAW_RANGE = THREE.MathUtils.degToRad(12);
export const PITCH_RANGE = THREE.MathUtils.degToRad(6);
/** Aim assist: within this angle of a peeking enemy the aim is pulled onto them. */
const ASSIST_RADIUS = THREE.MathUtils.degToRad(7);
const ASSIST_PULL = 0.85;

const INTRO_TIME = 1.4;
const ROUND_INTRO_TIME = 2.0;
const POST_TIME = 0.9;
const DEATH_TIME = 1.8;
const ROUND_END_TIME = 2.6;

export type Mode = "1v1" | "bot";
export type Phase = "lobby" | "roundIntro" | "intro" | "turn" | "post" | "roundEnd" | "matchEnd";
export type HitKind = "head" | "body" | "cover" | "miss";

export interface Player {
  slot: Slot;
  name: string;
  color: string;
  portrait: string;
  isBot: boolean;
  hp: number;
  rounds: number;
  bonus: number;
  // input (written by phone/keyboard/bot every frame)
  held: boolean;
  /** releasing now ducks without firing (raise-to-peek: the phone was lowered) */
  quiet?: boolean;
  aimX: number;
  aimY: number;
  // derived
  exposure: number;
  aiming: boolean;
  aimStart: number;
  yaw: number; // aim offset, radians
  pitch: number;
}

export interface ShotEvent {
  shooter: Slot;
  kind: HitKind;
  damage: number;
  point: THREE.Vector3;
  killed: boolean;
  blockDestroyed: boolean;
  dodged: boolean; // defender was peeking and got missed -> bonus bullet
  normal: THREE.Vector3;
  block: number; // index of the cover block hit, or -1
}

/** Compact authoritative state the online host streams to the other device. */
export interface Snapshot {
  ph: Phase;
  pt: number;
  r: number;
  sh: Slot;
  am: number;
  ta: number;
  w: Slot | null;
  // per player: hp, rounds, bonus, held(0/1), aiming(0/1), aimX, aimY
  ps: [number, number, number, number, number, number, number][];
  cv: number[][]; // cover block hp, per side
}

export type Look = "rivet" | "magpie" | "unit7";
export interface Profile {
  name: string;
  look: Look;
  color: string;
}
export const LOOK_ART: Record<Look, string> = { rivet: "portrait-a", magpie: "portrait-b", unit7: "portrait-bot" };

export interface GameEvents {
  onShot?: (e: ShotEvent) => void;
  onPhase?: (p: Phase) => void;
  onBonus?: (slot: Slot) => void;
}

export class Game {
  mode: Mode = "1v1";
  difficulty: Difficulty = 1;
  phase: Phase = "lobby";
  phaseT = 0; // time spent in current phase
  time = 0;
  round = 1;
  shooter: Slot = 0;
  firstShooter: Slot = 0;
  ammo = BASE_AMMO;
  turnAmmo = BASE_AMMO;
  timeLeft = TURN_TIME;
  lastShotAt = -10;
  paused = false;
  winner: Slot | null = null;
  /** Online guest: state comes from the host's snapshots; nothing is simulated here. */
  replica = false;
  /** Player whose input is predicted locally on a replica (never overwritten by snapshots). */
  localSlot: Slot | null = null;
  bot: Bot | null = null;
  players: [Player, Player];
  readonly events: GameEvents = {};

  private ray = new THREE.Raycaster();
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();

  constructor(
    readonly world: World,
    private fx: Fx,
  ) {
    this.players = [mkPlayer(0), mkPlayer(1)];
    this.ray.far = 60;
  }

  get defender(): Slot {
    return (1 - this.shooter) as Slot;
  }
  get inMatch() {
    return this.phase !== "lobby";
  }

  // ---------- flow ----------
  startMatch(mode: Mode, difficulty: Difficulty, names: [string, string]) {
    this.mode = mode;
    this.difficulty = difficulty;
    this.world.setOpponentLook(mode === "bot" ? "unit7" : "magpie");
    const [a, b] = this.players;
    Object.assign(a, { name: names[0] || "RIVET", color: "#ff8a1f", portrait: `${import.meta.env.BASE_URL}art/portrait-a.webp`, isBot: false, rounds: 0 });
    Object.assign(b, {
      name: mode === "bot" ? `UNIT-7 · ${["EASY", "NORMAL", "HARD"][difficulty]}` : names[1] || "MAGPIE",
      color: mode === "bot" ? "#38e2ff" : "#2fd0e8",
      portrait: mode === "bot" ? `${import.meta.env.BASE_URL}art/portrait-bot.webp` : `${import.meta.env.BASE_URL}art/portrait-b.webp`,
      isBot: mode === "bot",
      rounds: 0,
    });
    this.bot = mode === "bot" ? new Bot(difficulty) : null;
    this.round = 1;
    this.firstShooter = 0;
    this.winner = null;
    this.startRound();
  }

  /** Online 1v1: both sides bring their own avatar. The host simulates; a replica only mirrors. */
  startOnline(profiles: [Profile, Profile]) {
    this.mode = "1v1";
    this.bot = null;
    profiles.forEach((p, i) => {
      this.world.setLook(i as Slot, p.look);
      Object.assign(this.players[i]!, {
        name: p.name.toUpperCase(),
        color: p.color,
        portrait: `${import.meta.env.BASE_URL}art/${LOOK_ART[p.look]}.webp`,
        isBot: false,
        rounds: 0,
      });
    });
    this.round = 1;
    this.firstShooter = 0;
    this.winner = null;
    this.startRound();
  }

  toLobby() {
    this.setPhase("lobby");
    this.resetBoard();
  }

  private resetBoard() {
    for (const p of this.players) {
      p.hp = MAX_HP;
      p.bonus = 0;
      p.exposure = 0;
      p.aiming = false;
      p.held = false;
    }
    for (const c of this.world.covers) c.reset();
    for (const c of this.world.chars) c.revive();
  }

  private startRound() {
    this.resetBoard();
    this.shooter = ((this.firstShooter + this.round - 1) % 2) as Slot;
    this.setPhase("roundIntro");
  }

  private startTurn() {
    const s = this.players[this.shooter];
    this.ammo = BASE_AMMO + s.bonus;
    this.turnAmmo = this.ammo;
    s.bonus = 0;
    this.timeLeft = TURN_TIME;
    for (const p of this.players) p.aiming = false;
    this.bot?.newTurn(this);
    this.setPhase("intro");
  }

  private setPhase(p: Phase) {
    this.phase = p;
    this.phaseT = 0;
    this.events.onPhase?.(p);
  }

  // ---------- per-frame ----------
  update(dt: number) {
    this.time += dt;
    if (this.paused) return;
    this.phaseT += dt;
    const sh = this.players[this.shooter];
    const df = this.players[this.defender];

    if (this.bot && this.phase !== "lobby" && !this.replica) this.bot.update(dt, this, this.players[1]);

    // input -> aim angles (humans); the bot writes yaw/pitch itself
    for (const p of this.players) {
      if (p.isBot) continue;
      const sway = p.aiming ? 0.0035 : 0;
      p.yaw = -p.aimX * YAW_RANGE + Math.sin(this.time * 1.3 + p.slot) * sway;
      p.pitch = p.aimY * PITCH_RANGE + Math.sin(this.time * 1.9 + p.slot * 2) * sway * 0.8;
    }
    this.assistAim();

    if (this.replica) this.replicaStep();
    else switch (this.phase) {
      case "roundIntro":
        if (this.phaseT > ROUND_INTRO_TIME) this.startTurn();
        break;
      case "intro":
        if (this.phaseT > INTRO_TIME) this.setPhase("turn");
        break;
      case "turn": {
        this.timeLeft = Math.max(0, TURN_TIME - this.phaseT);
        // shooter: press = peek + aim, release = fire
        if (sh.held && !sh.aiming && this.time - this.lastShotAt > REPEEK_COOLDOWN && this.ammo > 0) {
          sh.aiming = true;
          sh.aimStart = this.time;
        } else if (!sh.held && sh.aiming) {
          sh.aiming = false;
          if (!sh.quiet && this.time - sh.aimStart >= MIN_AIM_TIME) this.fire();
        }
        if (this.phase !== "turn") break; // fire() may have ended the round
        if (this.ammo <= 0 && this.time - this.lastShotAt > 0.5) this.setPhase("post");
        else if (this.timeLeft <= 0) {
          sh.aiming = false;
          this.setPhase("post");
        }
        break;
      }
      case "post":
        if (df.hp <= 0) {
          if (this.phaseT > DEATH_TIME) this.endRound();
        } else if (this.phaseT > POST_TIME) {
          this.shooter = this.defender;
          this.startTurn();
        }
        break;
      case "roundEnd":
        if (this.phaseT > ROUND_END_TIME) {
          if (this.players.some((p) => p.rounds >= ROUNDS_TO_WIN)) {
            this.winner = this.players[0].rounds >= ROUNDS_TO_WIN ? 0 : 1;
            this.setPhase("matchEnd");
          } else {
            this.round++;
            this.startRound();
          }
        }
        break;
    }

    // exposure: defender shows only while holding; shooter rises while aiming
    const live = this.phase === "turn" || this.phase === "intro";
    for (const p of this.players) {
      const isShooter = p.slot === this.shooter;
      const want = live && p.hp > 0 && (isShooter ? p.aiming || (p.held && this.phase === "turn" && this.ammo > 0) : p.held) ? 1 : 0;
      const speed = want ? 1 / 0.13 : 1 / 0.11;
      p.exposure = want ? Math.min(1, p.exposure + dt * speed) : Math.max(0, p.exposure - dt * speed);
      this.world.chars[p.slot].exposure = p.exposure;
    }
  }

  /**
   * Aim assist for phone players: pointing roughly at a peeking enemy pulls the shot onto
   * their body, stronger the closer you are. Pointing straight at the TV already aims at
   * their cover, so "point and tap" lands hits without fine motor control.
   */
  private assistAim() {
    if (this.phase !== "turn") return;
    const sh = this.players[this.shooter];
    const df = this.players[this.defender];
    if (sh.isBot || !sh.aiming || df.exposure < 0.3) return;
    const head = this.world.chars[df.slot].head.getWorldPosition(this.assistTmp);
    head.y -= 0.3; // upper body: a bigger target than the head
    const want = this.aimAt(sh.slot, head);
    const dy = want.yaw - sh.yaw;
    const dp = want.pitch - sh.pitch;
    const d = Math.hypot(dy, dp);
    const k = ASSIST_PULL * THREE.MathUtils.smoothstep(ASSIST_RADIUS - d, 0, ASSIST_RADIUS * 0.6) * Math.min(1, df.exposure);
    sh.yaw += dy * k;
    sh.pitch += dp * k;
  }

  private assistTmp = new THREE.Vector3();

  private aimTarget: [number, number][] = [
    [0, 0],
    [0, 0],
  ];

  private replicaStep() {
    // snapshots arrive ~12 times a second: glide the other player's aim between them
    for (const p of this.players) {
      if (p.slot === this.localSlot) continue;
      const [tx, ty] = this.aimTarget[p.slot]!;
      p.aimX += (tx - p.aimX) * 0.35;
      p.aimY += (ty - p.aimY) * 0.35;
    }
    if (this.phase === "turn") this.timeLeft = Math.max(0, TURN_TIME - this.phaseT);
    // predict the local shooter's peek so it responds instantly; the host decides the shot
    const me = this.localSlot !== null ? this.players[this.localSlot] : null;
    if (me && me.slot === this.shooter && this.phase === "turn") {
      if (me.held && !me.aiming && this.ammo > 0 && this.time - this.lastShotAt > REPEEK_COOLDOWN) {
        me.aiming = true;
        me.aimStart = this.time;
      } else if (!me.held && me.aiming) me.aiming = false;
    } else if (me) me.aiming = false;
  }

  snapshot(): Snapshot {
    return {
      ph: this.phase,
      pt: +this.phaseT.toFixed(3),
      r: this.round,
      sh: this.shooter,
      am: this.ammo,
      ta: this.turnAmmo,
      w: this.winner,
      ps: this.players.map((p) => [p.hp, p.rounds, p.bonus, p.held ? 1 : 0, p.aiming ? 1 : 0, +p.aimX.toFixed(3), +p.aimY.toFixed(3)]),
      cv: this.world.covers.map((c) => c.blocks.map((b) => b.hp)),
    };
  }

  applySnapshot(s: Snapshot) {
    if (s.ph !== this.phase) {
      this.phase = s.ph;
      this.phaseT = s.pt;
      this.events.onPhase?.(s.ph);
    } else if (Math.abs(this.phaseT - s.pt) > 0.15) this.phaseT = s.pt;
    this.round = s.r;
    this.shooter = s.sh;
    this.ammo = s.am;
    this.turnAmmo = s.ta;
    this.winner = s.w;
    s.ps.forEach((v, i) => {
      const p = this.players[i]!;
      const ch = this.world.chars[i]!;
      const [hp, rounds, bonus, held, aiming, ax, ay] = v;
      if (hp <= 0 && p.hp > 0) ch.die();
      else if (hp > 0 && p.hp <= 0) ch.revive();
      p.hp = hp;
      p.rounds = rounds;
      p.bonus = bonus;
      if (i === this.localSlot) return;
      p.held = held === 1;
      if (aiming === 1 && !p.aiming) p.aimStart = this.time;
      p.aiming = aiming === 1;
      this.aimTarget[i] = [ax, ay];
    });
    s.cv.forEach((hps, side) => this.world.covers[side]?.sync(hps));
  }

  /** Replica: show a shot the host fired (HP and cover state follow in the next snapshot). */
  applyShot(e: ShotEvent) {
    this.lastShotAt = this.time;
    if (e.kind === "head" || e.kind === "body") {
      this.world.chars[1 - e.shooter]!.hit();
      this.fx.burst(e.point, e.normal, 6, 0xd23a2a);
    } else if (e.kind === "cover") {
      this.fx.burst(e.point, e.normal, e.blockDestroyed ? 16 : 6, 0x8f8b84);
      this.fx.impact(e.point, e.normal);
    }
    if (e.dodged) this.events.onBonus?.((1 - e.shooter) as Slot);
    const muzzle = this.world.chars[e.shooter].muzzle.getWorldPosition(new THREE.Vector3());
    this.fx.shot(muzzle, e.point);
    this.events.onShot?.(e);
  }

  private endRound() {
    const w = this.players[this.shooter];
    w.rounds++;
    this.setPhase("roundEnd");
  }

  // ---------- aiming / shooting ----------
  /** World-space direction for a player's aim offsets. */
  aimDir(slot: Slot, yaw: number, pitch: number, out = new THREE.Vector3()): THREE.Vector3 {
    const eye = this.world.chars[slot].eye(this.v1);
    const base = this.baseTarget(slot, this.v2).sub(eye).normalize();
    const by = Math.atan2(base.x, base.z) + yaw;
    const bp = Math.asin(base.y) + pitch;
    return out.set(Math.sin(by) * Math.cos(bp), Math.sin(bp), Math.cos(by) * Math.cos(bp));
  }

  /** Inverse of aimDir: offsets that point a player's eye at a world point. */
  aimAt(slot: Slot, point: THREE.Vector3): { yaw: number; pitch: number } {
    const eye = this.world.chars[slot].eye(new THREE.Vector3());
    const base = this.baseTarget(slot, new THREE.Vector3()).sub(eye).normalize();
    const d = point.clone().sub(eye).normalize();
    return {
      yaw: wrap(Math.atan2(d.x, d.z) - Math.atan2(base.x, base.z)),
      pitch: Math.asin(d.y) - Math.asin(base.y),
    };
  }

  /** Neutral aim point: the middle of the enemy's cover, around head height. */
  baseTarget(slot: Slot, out = new THREE.Vector3()) {
    const enemy = this.world.chars[1 - slot]!;
    return out.set(0, 1.3, enemy.root.position.z);
  }

  /** Cast the shooter's current aim. Pure query, no side effects. */
  trace(slot: Slot): { kind: HitKind; point: THREE.Vector3; object: THREE.Object3D | null; normal: THREE.Vector3 } {
    const p = this.players[slot];
    const eye = this.world.chars[slot].eye(new THREE.Vector3());
    const dir = this.aimDir(slot, p.yaw, p.pitch);
    this.world.scene.updateMatrixWorld();
    this.ray.set(eye, dir);
    const enemy = this.world.chars[1 - slot]!;
    const targets = [...this.world.covers[(1 - slot) as Slot].targets(), ...enemy.hitParts];
    const hit = this.ray.intersectObjects(targets, false)[0];
    if (!hit) return { kind: "miss", point: eye.clone().addScaledVector(dir, 40), object: null, normal: dir.clone().negate() };
    const kind: HitKind = hit.object.userData["block"] ? "cover" : (hit.object.userData["hit"] as HitKind);
    const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : dir.clone().negate();
    return { kind, point: hit.point, object: hit.object, normal };
  }

  private fire() {
    const slot = this.shooter;
    const df = this.players[this.defender];
    const t = this.trace(slot);
    this.ammo--;
    this.lastShotAt = this.time;

    let damage = 0;
    let killed = false;
    let blockDestroyed = false;
    let block = -1;
    if (t.kind === "head" || t.kind === "body") {
      damage = t.kind === "head" ? DMG_HEAD : DMG_BODY;
      df.hp = Math.max(0, df.hp - damage);
      this.world.chars[df.slot].hit();
      this.fx.burst(t.point, t.normal, 6, 0xd23a2a);
      if (df.hp <= 0) {
        killed = true;
        this.world.chars[df.slot].die();
      }
    } else if (t.kind === "cover" && t.object) {
      const cover = this.world.covers[this.defender];
      block = cover.blocks.indexOf(t.object.userData["ref"]);
      blockDestroyed = cover.damage(t.object.userData["ref"]);
      this.fx.burst(t.point, t.normal, blockDestroyed ? 16 : 6, 0x8f8b84);
      this.fx.impact(t.point, t.normal);
    }
    const dodged = (t.kind === "cover" || t.kind === "miss") && df.exposure > 0.5;
    if (dodged && df.bonus < MAX_BONUS) {
      df.bonus++;
      this.events.onBonus?.(df.slot);
    }
    const muzzle = this.world.chars[slot].muzzle.getWorldPosition(new THREE.Vector3());
    this.fx.shot(muzzle, t.point);
    this.events.onShot?.({ shooter: slot, kind: t.kind, damage, point: t.point, killed, blockDestroyed, dodged, normal: t.normal, block });
    if (killed) this.setPhase("post");
  }
}

function mkPlayer(slot: Slot): Player {
  return {
    slot,
    name: slot === 0 ? "RIVET" : "MAGPIE",
    color: slot === 0 ? "#ff8a1f" : "#2fd0e8",
    portrait: "",
    isBot: false,
    hp: MAX_HP,
    rounds: 0,
    bonus: 0,
    held: false,
    aimX: 0,
    aimY: 0,
    exposure: 0,
    aiming: false,
    aimStart: 0,
    yaw: 0,
    pitch: 0,
  };
}

function wrap(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
