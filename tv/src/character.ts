import * as THREE from "three";
import { SpriteRig, type SpriteKey } from "./sprite.ts";

// Low-poly character built from primitives. One "exposure" scalar drives the pose:
// 0 = crouched fully behind cover, 1 = standing up and aiming over it.

export interface Palette {
  skin: number;
  top: number; // jacket / vest
  accent: number; // stripes, visor, gloves
  pants: number;
  shoes: number;
  hat: "hardhat" | "beanie" | "antenna";
  hatColor: number;
}

export const PALETTES: Record<"rivet" | "magpie" | "unit7", Palette> = {
  // Rivet: rooftop rigger in a hi-vis vest and hard hat
  rivet: { skin: 0xc68a63, top: 0xff7a1a, accent: 0xf2f2f2, pants: 0x2f3a4f, shoes: 0x3a2b22, hat: "hardhat", hatColor: 0xffd23a },
  // Magpie: courier in a two-tone windbreaker with a teal visor
  magpie: { skin: 0x8a5a3c, top: 0x1d2433, accent: 0x2fd0e8, pants: 0xdad7cf, shoes: 0xf4f4f4, hat: "beanie", hatColor: 0xe8e6df },
  // UNIT-7: maintenance robot with a single cyan eye
  unit7: { skin: 0x9aa3ad, top: 0x59616b, accent: 0x38e2ff, pants: 0x3d434a, shoes: 0x2a2e33, hat: "antenna", hatColor: 0xff4d4d },
};

const mat = (c: number) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });

export class Character {
  readonly root = new THREE.Group();
  private upper = new THREE.Group(); // pivots at the hips
  private legL: THREE.Mesh;
  private legR: THREE.Mesh;
  private gun = new THREE.Group();
  readonly head: THREE.Mesh;
  readonly hitParts: THREE.Mesh[] = [];
  readonly muzzle = new THREE.Object3D();
  private flashMats: THREE.MeshLambertMaterial[] = [];
  private flashT = 0;
  private flinchT = 0;
  private deadT = -1;
  exposure = 0;
  kind = "";
  readonly sprite: SpriteRig;
  private rigHidden = false;

  constructor(
    p: Palette,
    readonly facing: 1 | -1,
    spriteKey: SpriteKey,
  ) {
    this.sprite = new SpriteRig(spriteKey);
    const skin = mat(p.skin),
      top = mat(p.top),
      accent = mat(p.accent),
      pants = mat(p.pants),
      shoes = mat(p.shoes),
      hatM = mat(p.hatColor),
      gunM = mat(0x23262b);
    this.flashMats = [skin, top, accent, pants];

    const legGeo = new THREE.BoxGeometry(0.17, 1, 0.2);
    legGeo.translate(0, 0.5, 0);
    this.legL = new THREE.Mesh(legGeo, pants);
    this.legR = new THREE.Mesh(legGeo, pants);
    this.legL.position.x = -0.12;
    this.legR.position.x = 0.12;
    const shoeGeo = new THREE.BoxGeometry(0.19, 0.1, 0.3);
    for (const leg of [this.legL, this.legR]) {
      const shoe = new THREE.Mesh(shoeGeo, shoes);
      shoe.position.set(leg.position.x, 0.05, 0.05);
      this.root.add(leg, shoe);
    }

    // torso + vest stripe
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.6, 0.3), top);
    torso.position.y = 0.3;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.32), accent);
    stripe.position.y = 0.22;
    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.14, 0.28), pants);
    hips.position.y = 0.02;

    // head
    this.head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), p.hat === "antenna" ? mat(p.skin) : skin);
    this.head.position.y = 0.8;
    const face = new THREE.Mesh(
      new THREE.BoxGeometry(p.hat === "antenna" ? 0.2 : 0.22, 0.06, 0.05),
      p.hat === "antenna" ? new THREE.MeshBasicMaterial({ color: p.accent }) : accent,
    );
    face.position.set(0, 0.02, 0.15);
    this.head.add(face);
    if (p.hat === "hardhat") {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), hatM);
      dome.position.y = 0.06;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 10), hatM);
      brim.position.set(0, 0.06, 0.03);
      this.head.add(dome, brim);
    } else if (p.hat === "beanie") {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.16, 8), hatM);
      cap.position.y = 0.12;
      this.head.add(cap);
    } else {
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 4), gunM);
      ant.position.set(0.08, 0.22, 0);
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.035), new THREE.MeshBasicMaterial({ color: p.hatColor }));
      tip.position.set(0.08, 0.34, 0);
      this.head.add(ant, tip);
    }

    // arms + rifle (held forward at chest height)
    const armGeo = new THREE.BoxGeometry(0.12, 0.12, 0.42);
    const armL = new THREE.Mesh(armGeo, top);
    armL.position.set(-0.2, 0.42, 0.2);
    armL.rotation.y = 0.35;
    const armR = new THREE.Mesh(armGeo, top);
    armR.position.set(0.2, 0.42, 0.18);
    armR.rotation.y = -0.15;
    const gun = this.gun;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.8), gunM);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 6), gunM);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.08, 0.02);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.08), gunM);
    mag.position.set(0, -0.1, 0.08);
    gun.add(body, scope, mag);
    gun.position.set(0.05, 0.5, 0.38);
    this.muzzle.position.set(0, 0.01, 0.42);
    gun.add(this.muzzle);

    this.upper.add(torso, stripe, hips, this.head, armL, armR, gun);
    this.root.add(this.upper);

    for (const m of [torso, stripe, hips, armL, armR, this.legL, this.legR]) {
      m.userData["hit"] = "body";
      this.hitParts.push(m);
    }
    this.head.userData["hit"] = "head";
    this.hitParts.push(this.head);
    this.root.rotation.y = facing === 1 ? 0 : Math.PI;
  }

  /** Call once per frame. */
  update(dt: number, t: number) {
    const e = this.exposure;
    const legH = THREE.MathUtils.lerp(0.3, 0.95, e);
    this.legL.scale.y = this.legR.scale.y = legH;
    this.upper.position.y = legH;
    const breathe = Math.sin(t * 2.1) * 0.01;
    let lean = THREE.MathUtils.lerp(0.32, 0.04, e) + breathe;
    if (this.flinchT > 0) {
      this.flinchT = Math.max(0, this.flinchT - dt);
      lean -= Math.sin((this.flinchT / 0.35) * Math.PI) * 0.35;
    }
    this.upper.rotation.x = lean;
    // rifle points up while crouched so it doesn't clip into the cover
    this.gun.rotation.x = THREE.MathUtils.lerp(-1.1, -lean, e);
    if (this.deadT >= 0) {
      this.deadT = Math.min(1, this.deadT + dt * 1.8);
      const k = 1 - (1 - this.deadT) ** 3;
      this.upper.rotation.x = THREE.MathUtils.lerp(lean, -1.35, k);
      this.upper.position.y = THREE.MathUtils.lerp(legH, 0.25, k);
    }
    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt);
      const f = this.flashT / 0.18;
      for (const m of this.flashMats) m.emissive.setRGB(f, f * 0.25, f * 0.2);
    }
  }

  /** Billboard the painted sprite toward the camera. Call after the camera moves. */
  syncSprite(camera: THREE.Camera, t: number, dt: number) {
    const s = this.sprite;
    if (s.ready && !this.rigHidden) {
      // the primitive rig stays as an invisible hitbox (material.visible=false still raycasts)
      this.rigHidden = true;
      this.root.traverse((o) => {
        if (o instanceof THREE.Mesh) (o.material as THREE.Material).visible = false;
      });
    }
    s.pivot.visible = s.shadowMesh.visible = this.root.visible;
    const dead = this.deadT >= 0 ? 1 - (1 - this.deadT) ** 3 : 0;
    s.update(camera, this.root.position, this.facing, this.exposure, dead, this.flashT / 0.18, this.flinchT / 0.35, t, dt);
  }

  recoil() {
    this.sprite.recoil();
  }

  hit() {
    this.flashT = 0.18;
    this.flinchT = 0.35;
  }
  die() {
    this.deadT = 0;
  }
  revive() {
    this.deadT = -1;
    this.flashT = 0;
    this.flinchT = 0;
    for (const m of this.flashMats) m.emissive.setRGB(0, 0, 0);
  }
  get dead() {
    return this.deadT >= 0;
  }

  /** Eye position used for aiming (standing pose, approximately at the head). */
  eye(out = new THREE.Vector3()) {
    return out.set(this.root.position.x + 0.05 * this.facing, 1.74, this.root.position.z + 0.22 * this.facing);
  }
}
