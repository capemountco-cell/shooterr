import * as THREE from "three";

// Shared "painted comic" look: cel-shaded toon materials, generated painted
// textures (tv/public/art/tex-*.webp), and inverted-hull ink outlines.

const gradient = (() => {
  // 3-step light ramp -> hard cel-shading bands
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(data, 3, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

const texCache = new Map<string, Promise<THREE.Texture | null>>();
const loader = new THREE.TextureLoader();
function loadTex(name: string): Promise<THREE.Texture | null> {
  let p = texCache.get(name);
  if (!p) {
    p = new Promise((res) =>
      loader.load(
        `${import.meta.env.BASE_URL}art/${name}.webp`,
        (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = 4;
          res(t);
        },
        undefined,
        () => res(null),
      ),
    );
    texCache.set(name, p);
  }
  return p;
}

const toonCache = new Map<string, THREE.MeshToonMaterial>();
/**
 * Cel-shaded material. With `tex`, the painted texture is applied once it loads
 * (and `tint` replaces the flat fallback colour). Materials are shared by key so
 * static geometry can be merged per material.
 */
export function toon(color: number, tex?: string, opts: { repeat?: [number, number]; tint?: number } = {}): THREE.MeshToonMaterial {
  const key = `${color}:${tex ?? ""}:${opts.repeat ?? ""}:${opts.tint ?? ""}`;
  const hit = toonCache.get(key);
  if (hit) return hit;
  const m = new THREE.MeshToonMaterial({ color, gradientMap: gradient });
  m.userData["key"] = key;
  if (tex) {
    void loadTex(tex).then((t) => {
      if (!t) return;
      const map = opts.repeat ? t.clone() : t;
      if (opts.repeat) {
        map.repeat.set(...opts.repeat);
        map.needsUpdate = true;
      }
      m.map = map;
      m.color.setHex(opts.tint ?? 0xffffff);
      m.needsUpdate = true;
    });
  }
  toonCache.set(key, m);
  return m;
}

export const outlineMaterial = new THREE.ShaderMaterial({
  uniforms: { width: { value: 0.028 }, color: { value: new THREE.Color(0x1a1410) } },
  vertexShader: /* glsl */ `
    uniform float width;
    void main() {
      vec3 p = position + normalize(normal) * width;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    void main() { gl_FragColor = vec4(color, 1.0); }`,
  side: THREE.BackSide,
});

/** Adds an ink outline shell as a child of the mesh (shares its geometry). */
export function outline(mesh: THREE.Mesh): THREE.Mesh {
  const o = new THREE.Mesh(mesh.geometry, outlineMaterial);
  o.raycast = () => {}; // never block shots
  mesh.add(o);
  return o;
}
