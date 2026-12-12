import * as THREE from "three";
import { Character, PALETTES } from "./character.ts";
import { Cover } from "./cover.ts";
import { toon, outlineMaterial } from "./look.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Rooftop construction site. Everything is flat-shaded primitives; no shadows.

export const CHAR_Z = 9.6; // players stand at z = ∓CHAR_Z
export const COVER_Z = 8.95;

const lam = (c: number) => toon(c);

export interface World {
  scene: THREE.Scene;
  covers: [Cover, Cover];
  chars: [Character, Character];
  setOpponentLook(kind: "magpie" | "unit7"): void;
  /** Swap a side's character (online avatars). */
  setLook(slot: 0 | 1, kind: "rivet" | "magpie" | "unit7"): void;
}

export function buildWorld(): World {
  const scene = new THREE.Scene();
  const sky = new THREE.Color(0x8fc6ea);
  scene.background = sky;
  scene.fog = new THREE.Fog(0xb9d7ea, 45, 200);

  scene.add(new THREE.HemisphereLight(0xe6f4ff, 0x8a7458, 1.5));
  const sun = new THREE.DirectionalLight(0xffe7bf, 2.2);
  sun.position.set(18, 30, 10);
  scene.add(sun);

  addSkyline(scene);
  // static set dressing is built as plain meshes, then merged per colour into a
  // handful of draw calls (≈190 -> ≈30), which matters on smart-TV GPUs
  const set = new THREE.Group();
  addRoof(set);
  addCrane(set, new THREE.Vector3(-17, -14, 8), 0.6);
  addCrane(set, new THREE.Vector3(22, -14, -14), -2.2);
  addProps(set);
  scene.add(mergeStatic(set));

  const covers: [Cover, Cover] = [new Cover(-COVER_Z), new Cover(COVER_Z)];
  covers[1].group.rotation.y = Math.PI;
  scene.add(covers[0].group, covers[1].group);

  const chars: [Character, Character] = [new Character(PALETTES.rivet, 1, "a"), new Character(PALETTES.magpie, -1, "b")];
  chars[0].root.position.set(0, 0, -CHAR_Z);
  chars[1].root.position.set(0, 0, CHAR_Z);
  for (const c of chars) scene.add(c.root, c.sprite.pivot, c.sprite.shadowMesh);

  const world: World = {
    scene,
    covers,
    chars,
    setOpponentLook(kind) {
      world.setLook(1, kind);
    },
    setLook(slot, kind) {
      const old = world.chars[slot];
      if (old.kind === kind) return;
      const fresh = new Character(PALETTES[kind], slot === 0 ? 1 : -1, kind === "unit7" ? "bot" : kind === "rivet" ? "a" : "b");
      fresh.kind = kind;
      fresh.root.position.copy(old.root.position);
      scene.remove(old.root);
      old.sprite.dispose(scene);
      scene.add(fresh.root, fresh.sprite.pivot, fresh.sprite.shadowMesh);
      world.chars[slot] = fresh;
    },
  };
  return world;
}

function addSkyline(scene: THREE.Scene) {
  // Painted panorama on a big inward-facing cylinder (generated art, see scripts/gen-art.mjs).
  const geo = new THREE.CylinderGeometry(190, 190, 120, 32, 1, true);
  const matl = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, fog: false });
  const cyl = new THREE.Mesh(geo, matl);
  cyl.position.y = 20; // the painting's horizon (1/3 up) lands at roof level
  scene.add(cyl);
  new THREE.TextureLoader().load(
    `${import.meta.env.BASE_URL}art/skyline.webp`,
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.MirroredRepeatWrapping;
      tex.repeat.set(4, 1);
      matl.map = tex;
      matl.needsUpdate = true;
    },
    undefined,
    () => matl.color.set(0x9ccbe8),
  );
}

function addRoof(scene: THREE.Object3D) {
  const slab = new THREE.Mesh(new THREE.BoxGeometry(18, 1, 36), lam(0x9a9a96));
  slab.position.y = -0.5;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 36), toon(0xa29f98, "tex-roof", { repeat: [4, 8] }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.002;
  floor.userData["noOutline"] = true;
  scene.add(slab, floor);
  // building body below the roof, so the edge reads as a drop
  const body = new THREE.Mesh(new THREE.BoxGeometry(18, 60, 36), lam(0x6d6f73));
  body.position.y = -31;
  scene.add(body);
  // painted lane markings
  const paint = new THREE.MeshLambertMaterial({ color: 0xf0c419 });
  for (const x of [-2.4, 2.4]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 16), paint);
    line.rotation.x = -Math.PI / 2;
    line.position.set(x, 0.01, 0);
    scene.add(line);
  }
  // parapet + safety rails on the long edges
  const parapet = lam(0x86847f);
  const rail = lam(0xffb020);
  for (const x of [-8.8, 8.8]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 36), parapet);
    wall.position.set(x, 0.25, 0);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 36), rail);
    bar.position.set(x, 1.1, 0);
    scene.add(wall, bar);
    for (let z = -17; z <= 17; z += 2.5) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.08), rail);
      post.position.set(x, 0.8, z);
      scene.add(post);
    }
  }
  // unfinished column grid behind each player
  const col = lam(0xb7b3aa);
  for (const z of [-15.5, 15.5]) {
    for (const x of [-6, -2, 2, 6]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.2, 0.5), col);
      c.position.set(x, 1.6, z);
      scene.add(c);
      const rebar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 4), lam(0x7a4a2a));
      rebar.position.set(x + 0.12, 3.6, z);
      scene.add(rebar);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(13, 0.4, 0.5), col);
    beam.position.set(0, 3.2, z);
    scene.add(beam);
  }
}

function addCrane(scene: THREE.Object3D, base: THREE.Vector3, yaw: number) {
  const y = lam(0xf2b21b);
  const g = new THREE.Group();
  const H = 46;
  // lattice mast: four chords plus zig-zag bracing
  for (const [x, z] of [
    [-0.7, -0.7],
    [0.7, -0.7],
    [-0.7, 0.7],
    [0.7, 0.7],
  ] as const) {
    const chord = new THREE.Mesh(new THREE.BoxGeometry(0.18, H, 0.18), y);
    chord.position.set(x, H / 2, z);
    g.add(chord);
  }
  const braceGeo = new THREE.BoxGeometry(0.1, 2.1, 0.1);
  for (let h = 1; h < H - 1; h += 2) {
    for (const side of [0, 1, 2, 3]) {
      const b = new THREE.Mesh(braceGeo, y);
      const ang = (side * Math.PI) / 2;
      b.position.set(Math.sin(ang) * 0.7, h, Math.cos(ang) * 0.7);
      b.rotation.y = ang;
      b.rotation.x = 0.0;
      b.rotation.z = (h / 2) % 2 ? 0.6 : -0.6;
      g.add(b);
    }
  }
  // jib + counter-jib + cab + counterweight
  const jib = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 34), y);
  jib.position.set(0, H + 0.6, 12);
  const counter = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1, 10), y);
  counter.position.set(0, H + 0.5, -6);
  const weight = new THREE.Mesh(new THREE.BoxGeometry(2, 2.2, 2.4), lam(0x5b5e63));
  weight.position.set(0, H - 0.4, -9.5);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.8), lam(0xeeeeee));
  cab.position.set(0.9, H - 0.6, 0.9);
  const peak = new THREE.Mesh(new THREE.ConeGeometry(0.9, 5, 4), y);
  peak.position.set(0, H + 3.6, 0);
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 14, 3), lam(0x333333));
  cable.position.set(0, H - 7, 22);
  const hook = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.3), lam(0x333333));
  hook.position.set(0, H - 14.2, 22);
  g.add(jib, counter, weight, cab, peak, cable, hook);
  g.position.copy(base);
  g.rotation.y = yaw;
  scene.add(g);
}

function addProps(scene: THREE.Object3D) {
  const barrelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.92, 10);
  const barrelMat = toon(0xf3c623, "tex-barrel");
  const ringMat = lam(0xc99a10);
  const barrel = (x: number, z: number, yy = 0) => {
    const b = new THREE.Mesh(barrelGeo, barrelMat);
    b.position.set(x, 0.46 + yy, z);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.345, 0.05, 10), ringMat);
    ring.position.y = 0.15;
    b.add(ring);
    scene.add(b);
  };
  for (const s of [-1, 1]) {
    barrel(-3.6, s * 9.4);
    barrel(-4.3, s * 9.0);
    barrel(-3.9, s * 9.9);
    barrel(3.8, s * 8.8);
    barrel(4.5, s * 9.3);
    // cement bags on a pallet
    const pallet = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.15, 1.1), lam(0xa0784a));
    pallet.position.set(-5.8 * s, 0.075, 6 * s);
    scene.add(pallet);
    for (let i = 0; i < 6; i++) {
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.18, 0.45), i % 2 ? toon(0xd9d2c1, "tex-sack", { repeat: [0.333, 0.333] }) : toon(0xcfc6b2, "tex-sack", { tint: 0xe9e2d4, repeat: [0.333, 0.25] }));
      bag.position.set(-5.8 * s + ((i % 2) - 0.5) * 0.62, 0.24 + Math.floor(i / 2) * 0.18, 6 * s);
      scene.add(bag);
    }
    // rebar bundle
    for (let i = 0; i < 5; i++) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 4, 4), lam(0x8a4f2b));
      r.rotation.z = Math.PI / 2;
      r.position.set(5.6 * s, 0.08 + (i % 2) * 0.08, -3 * s + i * 0.1);
      scene.add(r);
    }
  }
  // site container + generator midfield (off the firing line)
  const container = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 5.5), toon(0x2f7d6d, "tex-container"));
  container.position.set(6.6, 1.2, 1.5);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2, 1.2), lam(0x246152));
  door.position.set(5.38, 1.1, 1.5);
  const gen = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 0.9), toon(0xd6402f, "tex-generator", { repeat: [0.333, 0.333] }));
  gen.position.set(-6.4, 0.5, -1);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), toon(0xb88a4f, "tex-crate"));
  crate.position.set(-6.2, 0.55, 1.4);
  crate.rotation.y = 0.4;
  const cone = (x: number, z: number) => {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.5, 10), toon(0xff6a1a, "tex-cone"));
    c.position.set(x, 0.25, z);
    scene.add(c);
  };
  cone(-2.9, -4);
  cone(2.9, 4.5);
  cone(2.9, -1);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.2, 10), toon(0xd6402f, "tex-generator", { repeat: [0.333, 0.333] }));
  tank.rotation.z = Math.PI / 2;
  tank.position.set(-6.4, 1.15, -1);
  for (const dz of [-0.48, 0.48]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.06), lam(0x222222));
    bar.position.set(-6.4, 1.02, -1 + dz);
    scene.add(bar);
  }
  // a cone base so they don't float
  for (const c of scene.children.filter((o) => o instanceof THREE.Mesh && o.geometry instanceof THREE.ConeGeometry)) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.34), lam(0x2a2a2a));
    base.position.set(c.position.x, 0.015, c.position.z);
    scene.add(base);
  }
  scene.add(container, door, gen, crate, tank);
}

function mergeStatic(group: THREE.Group): THREE.Group {
  group.updateMatrixWorld(true);
  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh) return;
    const m = o.material as THREE.MeshLambertMaterial;
    const key = (m.userData["key"] as string | undefined) ?? `${m.type}:${m.color.getHexString()}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat: m, geos: [] }));
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    // skip flat decals and hair-thin parts (rebar, cables) when inking
    const thin = o.geometry instanceof THREE.CylinderGeometry && (o.geometry.parameters.radiusTop ?? 1) < 0.05;
    g.userData["noOutline"] = !!o.userData["noOutline"] || o.geometry instanceof THREE.PlaneGeometry || thin;
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
    b.geos.push(g);
  });
  const out = new THREE.Group();
  const inked: THREE.BufferGeometry[] = [];
  for (const { mat, geos } of buckets.values()) {
    const merged = mergeGeometries(geos, false);
    if (merged) out.add(new THREE.Mesh(merged, mat));
  }
  for (const b of buckets.values()) for (const g of b.geos) if (!g.userData["noOutline"]) inked.push(g);
  // one merged ink-outline shell for all static scenery: a single extra draw call
  const shell = mergeGeometries(
    inked.map((g) => {
      const c = new THREE.BufferGeometry();
      c.setAttribute("position", g.getAttribute("position"));
      c.setAttribute("normal", g.getAttribute("normal"));
      return c;
    }),
    false,
  );
  if (shell) out.add(new THREE.Mesh(shell, outlineMaterial));
  for (const b of buckets.values()) for (const g of b.geos) g.dispose();
  return out;
}
