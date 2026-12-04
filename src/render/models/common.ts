import * as THREE from 'three';

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: string | number, rough = 0.6, metal = 0.2, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${rough}|${metal}`;
  const plain = !Object.keys(extra).length;
  if (plain && matCache.has(key)) return matCache.get(key)!;
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
  if (plain) matCache.set(key, m);
  return m;
}
export const M = {
  steel: () => mat(0x5b5f66, 0.45, 0.7),
  darkSteel: () => mat(0x2a2c30, 0.6, 0.5),
  black: () => mat(0x161616, 0.7, 0.3),
  glass: () => mat(0x1d2a33, 0.08, 0.9, { transparent: true, opacity: 0.55 }),
  concrete: () => mat(0xa8a59c, 0.92, 0),
  concreteDark: () => mat(0x7d7a72, 0.95, 0),
  brick: () => mat(0x8c4a36, 0.9, 0),
  roof: () => mat(0x4a4f55, 0.75, 0.3),
  rust: () => mat(0x6b4630, 0.85, 0.3),
  coal: () => mat(0x1a1a1c, 0.95, 0.05),
  wood: () => mat(0x8a6238, 0.9, 0),
  yellow: () => mat(0xe0b020, 0.6, 0.3),
};

export function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true;
  parent?.add(mesh); return mesh;
}
export function cyl(rt: number, rb: number, h: number, m: THREE.Material, seg = 16, parent?: THREE.Object3D): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.castShadow = true; mesh.receiveShadow = true; parent?.add(mesh); return mesh;
}
/** Extrudiertes Profil (Profil in der z/y-Ebene, x = Extrusionsrichtung) */
export function extrudeX(shape: THREE.Shape, length: number, m: THREE.Material, parent?: THREE.Object3D): THREE.Mesh {
  const g = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
  g.translate(0, 0, -length / 2); g.rotateY(Math.PI / 2);
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; parent?.add(mesh); return mesh;
}
export function shapeFrom(pts: [number, number][]): THREE.Shape { const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) s.lineTo(p[0], p[1]); s.closePath(); return s; }
