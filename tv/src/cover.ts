import * as THREE from "three";
import { toon, outline } from "./look.ts";

// A destructible cover wall made of stacked concrete blocks. Each block takes two
// hits: the first cracks it, the second knocks it out and opens a hole that shots
// can pass through.

export const COVER_COLS = 5;
export const COVER_ROWS = 3;
export const BLOCK_W = 0.5;
export const BLOCK_H = 1.3 / COVER_ROWS;
export const BLOCK_D = 0.45;

const blockGeo = new THREE.BoxGeometry(BLOCK_W * 0.97, BLOCK_H * 0.96, BLOCK_D);
const tints = [0xffffff, 0xeeebe6, 0xf6f3ee, 0xe2dfda];
const okMats = tints.map((t, i) => toon([0xa7a49c, 0x9c998f, 0xb1aea5, 0x94918a][i]!, "tex-block", { tint: t }));
const crackMat = toon(0x6f6c66, "tex-block", { tint: 0x8a8580 });

export class Block {
  hp = 2;
  constructor(
    readonly mesh: THREE.Mesh,
    readonly home: THREE.Vector3,
    readonly mat: THREE.Material,
  ) {}
}

export class Cover {
  readonly group = new THREE.Group();
  readonly blocks: Block[] = [];

  constructor(z: number) {
    this.group.position.set(0, 0, z);
    let i = 0;
    for (let r = 0; r < COVER_ROWS; r++) {
      for (let c = 0; c < COVER_COLS; c++) {
        const m = okMats[i++ % okMats.length]!;
        const mesh = new THREE.Mesh(blockGeo, m);
        // running bond: offset every other row a little
        const x = (c - (COVER_COLS - 1) / 2) * BLOCK_W + (r % 2 ? 0.06 : -0.06);
        const home = new THREE.Vector3(x, BLOCK_H * (r + 0.5), 0);
        mesh.position.copy(home);
        mesh.userData["block"] = true;
        outline(mesh);
        this.group.add(mesh);
        const b = new Block(mesh, home, m);
        mesh.userData["ref"] = b;
        this.blocks.push(b);
      }
    }
    // rubble base so it reads as a construction barrier
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(COVER_COLS * BLOCK_W + 0.4, 0.06, BLOCK_D + 0.3),
      toon(0x77746d),
    );
    base.position.y = 0.03;
    this.group.add(base);
  }

  targets(): THREE.Object3D[] {
    return this.blocks.filter((b) => b.hp > 0).map((b) => b.mesh);
  }

  /** Returns true when the block was destroyed. */
  damage(b: Block): boolean {
    b.hp--;
    if (b.hp === 1) {
      b.mesh.material = crackMat;
      b.mesh.scale.setScalar(0.93);
      b.mesh.rotation.set((Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.15);
      return false;
    }
    b.mesh.visible = false;
    return true;
  }

  /** Bring block damage in line with the host's (online replica). */
  sync(hps: number[]) {
    this.blocks.forEach((b, i) => {
      const want = hps[i] ?? 2;
      if (want > b.hp) this.resetBlock(b);
      while (b.hp > want) this.damage(b);
    });
  }

  private resetBlock(b: Block) {
    b.hp = 2;
    b.mesh.visible = true;
    b.mesh.material = b.mat;
    b.mesh.scale.setScalar(1);
    b.mesh.rotation.set(0, 0, 0);
    b.mesh.position.copy(b.home);
  }

  reset() {
    for (const b of this.blocks) {
      b.hp = 2;
      b.mesh.visible = true;
      b.mesh.material = b.mat;
      b.mesh.scale.setScalar(1);
      b.mesh.rotation.set(0, 0, 0);
      b.mesh.position.copy(b.home);
    }
  }
}
