import * as THREE from "three";
import type { Difficulty } from "../../shared/protocol.ts";
import type { Game, Player } from "./game.ts";

// Simple bot: randomized peek timing, imperfect reaction and aim.
// It always plays slot 1 and drives the same `held` / yaw / pitch inputs a phone would.

interface Tuning {
  reaction: [number, number]; // s before it shoots at a peeking target
  aimErr: number; // metres, std-dev of aim error at the target
  headChance: number;
  turnRate: number; // rad/s aim slew
  settle: [number, number]; // s holding aim before release
  patience: [number, number]; // s it waits for a peek before chipping cover
  hide: [number, number];
  peek: [number, number];
  baitAfterShot: number; // chance to peek right after the shooter fires
}

const TUNING: Record<Difficulty, Tuning> = {
  0: { reaction: [0.55, 0.9], aimErr: 0.42, headChance: 0.15, turnRate: 0.35, settle: [0.35, 0.6], patience: [1.2, 2.0], hide: [0.7, 1.6], peek: [0.6, 1.1], baitAfterShot: 0.1 },
  1: { reaction: [0.32, 0.55], aimErr: 0.24, headChance: 0.35, turnRate: 0.6, settle: [0.22, 0.4], patience: [0.9, 1.6], hide: [0.8, 2.0], peek: [0.35, 0.7], baitAfterShot: 0.35 },
  2: { reaction: [0.24, 0.4], aimErr: 0.16, headChance: 0.45, turnRate: 0.9, settle: [0.15, 0.28], patience: [0.7, 1.2], hide: [0.9, 2.3], peek: [0.2, 0.42], baitAfterShot: 0.6 },
};

const rand = ([a, b]: [number, number]) => a + Math.random() * (b - a);
const gauss = () => {
  let u = 0,
    v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

export class Bot {
  private t: Tuning;
  // shooter state
  private mode: "wait" | "aim" = "wait";
  private timer = 0;
  private aimFor = 0;
  private seenFor = 0;
  private reaction = 0;
  private settle = 0;
  private patience = 0;
  private err = new THREE.Vector3();
  private wantHead = false;
  // defender state
  private peeking = false;
  private lastSeenShot = -10;
  private timer2 = 0;
  /** Where the bot is currently trying to aim (for the laser sight). */
  target = new THREE.Vector3();

  constructor(readonly difficulty: Difficulty) {
    this.t = TUNING[difficulty];
  }

  newTurn(_g: Game) {
    this.mode = "wait";
    this.timer = rand([0.3, 0.9]);
    this.peeking = false;
    this.timer2 = rand(this.t.hide) * 0.6;
  }
  update(dt: number, g: Game, me: Player) {
    if (g.phase !== "turn" && g.phase !== "intro") {
      me.held = false;
      return;
    }
    if (g.shooter === me.slot) this.shoot(dt, g, me);
    else this.defend(dt, g, me);
  }

  private shoot(dt: number, g: Game, me: Player) {
    if (g.phase !== "turn") {
      me.held = false;
      return;
    }
    const foe = g.players[g.defender];
    const foeChar = g.world.chars[foe.slot];
    const exposed = foe.exposure > 0.6;
    this.seenFor = exposed ? this.seenFor + dt : 0;

    if (this.mode === "wait") {
      me.held = false;
      this.timer -= dt;
      if (this.timer <= 0 && g.ammo > 0) {
        this.mode = "aim";
        this.aimFor = 0;
        this.reaction = rand(this.t.reaction);
        this.settle = rand(this.t.settle);
        this.patience = rand(this.t.patience);
        this.wantHead = Math.random() < this.t.headChance;
        this.err.set(gauss() * this.t.aimErr, gauss() * this.t.aimErr * 0.7, 0);
        me.held = true;
      }
      return;
    }

    // aiming
    me.held = true;
    this.aimFor += dt;
    const head = foeChar.head.getWorldPosition(new THREE.Vector3());
    if (exposed && this.seenFor > 0.05) {
      // track the peeking player
      this.target.copy(head);
      if (!this.wantHead) this.target.y -= 0.38;
    } else {
      // chip the cover where their head would be
      this.target.set(foeChar.root.position.x, 1.05, foeChar.root.position.z);
    }
    this.target.add(this.err);
    const want = g.aimAt(me.slot, this.target);
    const step = this.t.turnRate * dt;
    me.yaw += THREE.MathUtils.clamp(want.yaw - me.yaw, -step, step);
    me.pitch += THREE.MathUtils.clamp(want.pitch - me.pitch, -step, step);
    const onTarget = Math.abs(want.yaw - me.yaw) < 0.004 && Math.abs(want.pitch - me.pitch) < 0.004;

    const shotsLeft = g.ammo;
    const urgent = g.timeLeft < shotsLeft * 0.75 + 0.2;
    const ready = this.aimFor > this.settle && onTarget;
    const reason = (exposed && this.seenFor > this.reaction) || this.aimFor > this.patience || urgent;
    if ((ready && reason) || g.timeLeft < 0.25) {
      me.held = false; // release -> Game fires on this frame
      this.mode = "wait";
      this.timer = rand([0.3, 0.7]);
    }
  }

  private defend(dt: number, g: Game, me: Player) {
    me.aiming = false;
    // bait: pop up right after a shot, when the shooter has to re-peek
    if (g.lastShotAt !== this.lastSeenShot) {
      this.lastSeenShot = g.lastShotAt;
      if (!this.peeking && Math.random() < this.t.baitAfterShot) {
        this.peeking = true;
        this.timer2 = rand(this.t.peek) * 0.7;
      }
    }
    this.timer2 -= dt;
    if (this.timer2 <= 0) {
      this.peeking = !this.peeking;
      this.timer2 = rand(this.peeking ? this.t.peek : this.t.hide);
    }
    me.held = this.peeking && me.hp > 0;
  }
}
