import * as THREE from "three";
import type { Slot } from "../../shared/protocol.ts";
import { MIN_AIM_TIME, type Game } from "./game.ts";
import type { World } from "./world.ts";
import type { Hud } from "./hud.ts";

// Follow camera shared by the TV and the phone (online) view. `focus` is the
// fighter we stand behind. On narrow screens the vertical FOV is widened so the
// enemy cover still fits across.
export class CameraRig {
  scopeAmt = 0;
  recoil = 0;
  shake = 0;
  private pos = new THREE.Vector3(0, 8, -20);
  private look = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  constructor(
    private camera: THREE.PerspectiveCamera,
    private world: World,
    private game: Game,
    private hud: Hud,
  ) {}

  /** Vertical FOV that keeps roughly the 16:9 framing's horizontal view on a narrower screen. */
  private fit(vfov: number): number {
    const aspect = this.camera.aspect;
    if (aspect >= 16 / 9 - 0.01) return vfov;
    const t = Math.tan(THREE.MathUtils.degToRad(vfov / 2));
    const hHalf = Math.atan(t * (16 / 9)) * (aspect < 1.2 ? 0.82 : 1);
    return Math.min(92, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hHalf) / aspect)));
  }

  update(dt: number, t: number, focus: Slot) {
    const { game, world, camera } = this;
    const k = 1 - Math.exp(-dt * 7);
    let fov = 50;
    const wantPos = this.a;
    const wantLook = this.b;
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
      const c = world.chars[focus];
      const f = c.facing;
      const sh = game.players[game.shooter];
      scoped = focus === game.shooter && sh.aiming && game.time - sh.aimStart > MIN_AIM_TIME * 0.5;
      if (scoped) {
        const eye = c.eye(wantPos);
        const dir = game.aimDir(game.shooter, sh.yaw, sh.pitch + this.recoil * 0.02);
        wantLook.copy(eye).addScaledVector(dir, 10);
        fov = 9;
      } else {
        // over the shoulder: own fighter in the lower foreground, enemy cover above centre
        wantPos.set(c.root.position.x - 1.35 * f, 2.35, c.root.position.z - 3.6 * f);
        wantLook.set(0, 0.55, c.root.position.z + 7.5 * f);
        fov = 46;
      }
    }

    this.scopeAmt += ((scoped ? 1 : 0) - this.scopeAmt) * (1 - Math.exp(-dt * 25));
    const snap = scoped || this.scopeAmt > 0.5;
    this.pos.lerp(wantPos, snap ? 1 - Math.exp(-dt * 30) : k);
    this.look.lerp(wantLook, snap ? 1 - Math.exp(-dt * 30) : k);
    camera.position.copy(this.pos);
    if (this.shake > 0) {
      camera.position.x += (Math.random() - 0.5) * this.shake * (scoped ? 0.03 : 0.25);
      camera.position.y += (Math.random() - 0.5) * this.shake * (scoped ? 0.03 : 0.25);
    }
    camera.lookAt(this.look);
    camera.fov += (this.fit(fov) - camera.fov) * (1 - Math.exp(-dt * (scoped ? 30 : 10)));
    camera.updateProjectionMatrix();
    this.hud.scope(this.scopeAmt > 0.6);
    // hide your own model while looking down the scope
    world.chars[game.shooter].root.visible = !(this.scopeAmt > 0.6);
    world.chars[game.defender].root.visible = true;
    this.recoil = Math.max(0, this.recoil - dt * 6);
    this.shake = Math.max(0, this.shake - dt * 1.5);
  }
}
