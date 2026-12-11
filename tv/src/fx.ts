import * as THREE from "three";

// Pooled, cheap effects: tracers, muzzle flashes, debris, aim lasers.

const debrisGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
const MAX_DEBRIS = 96;

export class Fx {
  private tracers: { mesh: THREE.Mesh; life: number }[] = [];
  private flashes: { mesh: THREE.Mesh; life: number }[] = [];
  private debris: THREE.InstancedMesh;
  private parts: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; life: number }[] = [];
  private sparks: THREE.InstancedMesh;
  private sparkParts: { p: THREE.Vector3; v: THREE.Vector3; life: number }[] = [];
  readonly lasers: [THREE.Mesh, THREE.Mesh];
  private tmp = new THREE.Object3D();

  constructor(private scene: THREE.Scene) {
    const tracerMat = new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, depthWrite: false });
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    for (let i = 0; i < 6; i++) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 4, 1, true), tracerMat.clone());
      t.visible = false;
      scene.add(t);
      this.tracers.push({ mesh: t, life: 0 });
      const f = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), flashMat.clone());
      f.visible = false;
      scene.add(f);
      this.flashes.push({ mesh: f, life: 0 });
    }
    this.debris = new THREE.InstancedMesh(debrisGeo, new THREE.MeshLambertMaterial({ color: 0x8f8b84, flatShading: true }), MAX_DEBRIS);
    this.debris.count = 0;
    this.debris.frustumCulled = false;
    scene.add(this.debris);
    // additive streaks for bullet impacts
    const sparkGeo = new THREE.BoxGeometry(0.025, 0.025, 0.22);
    this.sparks = new THREE.InstancedMesh(
      sparkGeo,
      new THREE.MeshBasicMaterial({ color: 0xffc94a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      64,
    );
    this.sparks.count = 0;
    this.sparks.frustumCulled = false;
    scene.add(this.sparks);
    const laserMat = () => new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.55, depthWrite: false });
    this.lasers = [0, 1].map(() => {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 3, 1, true), laserMat());
      l.visible = false;
      scene.add(l);
      return l;
    }) as unknown as [THREE.Mesh, THREE.Mesh];
  }

  shot(from: THREE.Vector3, to: THREE.Vector3) {
    const t = this.tracers.find((x) => x.life <= 0) ?? this.tracers[0]!;
    stretch(t.mesh, from, to);
    t.life = 0.09;
    t.mesh.visible = true;
    const f = this.flashes.find((x) => x.life <= 0) ?? this.flashes[0]!;
    f.mesh.position.copy(from);
    f.mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    f.life = 0.06;
    f.mesh.visible = true;
  }

  burst(at: THREE.Vector3, normal: THREE.Vector3, n: number, color?: number) {
    if (color !== undefined) (this.debris.material as THREE.MeshLambertMaterial).color.setHex(color);
    for (let i = 0; i < n; i++) {
      if (this.parts.length >= MAX_DEBRIS) this.parts.shift();
      const v = normal
        .clone()
        .multiplyScalar(2 + Math.random() * 3)
        .add(new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 4, (Math.random() - 0.5) * 4));
      this.parts.push({ p: at.clone(), v, r: new THREE.Euler(Math.random() * 3, Math.random() * 3, 0), life: 0.9 + Math.random() * 0.5 });
    }
  }

  /** Bright sparks + flash at an impact point (cover chips, ricochets). */
  impact(at: THREE.Vector3, normal: THREE.Vector3, n = 14) {
    for (let i = 0; i < n; i++) {
      if (this.sparkParts.length >= 64) this.sparkParts.shift();
      const v = normal
        .clone()
        .multiplyScalar(3 + Math.random() * 4)
        .add(new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 5, (Math.random() - 0.5) * 7));
      this.sparkParts.push({ p: at.clone(), v, life: 0.18 + Math.random() * 0.25 });
    }
    const f = this.flashes.find((x) => x.life <= 0) ?? this.flashes[0]!;
    f.mesh.position.copy(at);
    f.life = 0.06;
    f.mesh.visible = true;
  }

  setLaser(i: 0 | 1, from: THREE.Vector3 | null, to?: THREE.Vector3) {
    const l = this.lasers[i];
    if (!from || !to) {
      l.visible = false;
      return;
    }
    stretch(l, from, to);
    l.visible = true;
  }

  update(dt: number) {
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        (t.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, t.life / 0.09);
        if (t.life <= 0) t.mesh.visible = false;
      }
    }
    for (const f of this.flashes) {
      if (f.life > 0) {
        f.life -= dt;
        f.mesh.scale.setScalar(1 + (0.06 - f.life) * 12);
        if (f.life <= 0) f.mesh.visible = false;
      }
    }
    let n = 0;
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.v.y -= 14 * dt;
      p.p.addScaledVector(p.v, dt);
      if (p.p.y < 0.045) {
        p.p.y = 0.045;
        p.v.set(p.v.x * 0.4, -p.v.y * 0.25, p.v.z * 0.4);
      }
      p.r.x += dt * 6;
      this.tmp.position.copy(p.p);
      this.tmp.rotation.copy(p.r);
      this.tmp.scale.setScalar(Math.min(1, p.life * 2));
      this.tmp.updateMatrix();
      this.debris.setMatrixAt(n++, this.tmp.matrix);
    }
    this.parts = this.parts.filter((p) => p.life > 0);
    this.debris.count = n;
    let k = 0;
    for (const sp of this.sparkParts) {
      sp.life -= dt;
      if (sp.life <= 0) continue;
      sp.v.y -= 9 * dt;
      sp.p.addScaledVector(sp.v, dt);
      this.tmp.position.copy(sp.p);
      this.tmp.lookAt(this.tmp.position.clone().add(sp.v));
      this.tmp.scale.set(1, 1, Math.min(1.5, sp.v.length() * 0.12));
      this.tmp.updateMatrix();
      this.sparks.setMatrixAt(k++, this.tmp.matrix);
    }
    this.sparkParts = this.sparkParts.filter((sp) => sp.life > 0);
    this.sparks.count = k;
    this.sparks.instanceMatrix.needsUpdate = true;
    this.debris.instanceMatrix.needsUpdate = true;
  }
}

const up = new THREE.Vector3(0, 1, 0);
function stretch(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(up, d.normalize());
}
