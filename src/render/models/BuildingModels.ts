/**
 * Prozedurale Industrie- und Bahnhofsmodelle. Lokales System: +x = Längsachse, y = oben.
 */
import * as THREE from 'three';
import { box, cyl, M, mat } from './common';
import { windowTexture } from '../textures';

export interface Heap { mesh: THREE.Object3D; good: string; source: 'in' | 'out' | 'station'; base: number }
export interface Emitter { pos: THREE.Vector3; kind: 'steam' | 'smoke' | 'dust' | 'glow'; scale: number }
export interface BuildingModel { group: THREE.Group; heaps: Heap[]; emitters: Emitter[]; spinners: THREE.Object3D[]; nightMats: THREE.MeshStandardMaterial[]; belts?: THREE.Vector3[] }

let litWin: THREE.Texture | null = null, dayWin: THREE.Texture | null = null;
function windowMat(color: number, rx: number, ry: number): THREE.MeshStandardMaterial {
  litWin ??= windowTexture(true); dayWin ??= windowTexture(false);
  const d = dayWin.clone(); d.repeat.set(rx, ry); d.needsUpdate = true;
  const l = litWin.clone(); l.repeat.set(rx, ry); l.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ color, map: d, emissiveMap: l, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.85 });
}

function hall(parent: THREE.Object3D, l: number, w: number, h: number, color: number, x: number, z: number, nightMats: THREE.MeshStandardMaterial[], roofColor = 0x555a60, sawtooth = false) {
  const wm = windowMat(color, Math.max(1, l / 10), Math.max(1, h / 8));
  nightMats.push(wm);
  const b = box(l, h, w, wm, x, h / 2, z, parent);
  if (sawtooth) {
    const n = Math.max(2, Math.floor(l / 12));
    for (let i = 0; i < n; i++) {
      const tri = new THREE.Shape(); tri.moveTo(0, 0); tri.lineTo(l / n, 0); tri.lineTo(l / n, 3.5); tri.closePath();
      const g = new THREE.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false }); g.translate(-l / 2 + i * l / n, h, -w / 2);
      const m = new THREE.Mesh(g, mat(roofColor, 0.8, 0.2)); m.position.x = x; m.position.z = z; m.castShadow = true; parent.add(m);
    }
  } else {
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.75, w * 0.75, l, 3, 1), mat(roofColor, 0.8, 0.25));
    roof.rotation.z = Math.PI / 2; roof.scale.set(1, 1, 0.35 * 1.2); roof.position.set(x, h + w * 0.18, z);
    roof.rotation.x = Math.PI / 2 * 0; roof.castShadow = true;
    // flaches Satteldach aus zwei Platten
    parent.remove(roof);
    for (const s of [1, -1]) { const p = box(l + 0.6, 0.3, w * 0.56, mat(roofColor, 0.8, 0.25), x, h + 1.6, z + s * w * 0.25, parent); p.rotation.x = s * 0.25; }
    box(l, 1.2, w - 1, mat(color, 0.9, 0), x, h + 0.6, z, parent);
  }
  return b;
}

function chimney(parent: THREE.Object3D, h: number, r: number, x: number, z: number, banded = true) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  const bands = banded ? 6 : 1;
  for (let i = 0; i < bands; i++) {
    const seg = h / bands; const r0 = r * (1 - (i * seg) / h * 0.35), r1 = r * (1 - ((i + 1) * seg) / h * 0.35);
    const c = cyl(r1, r0, seg, banded && i >= bands - 2 ? mat(i % 2 ? 0xc8c8c8 : 0xb03020, 0.8, 0) : M.concrete(), 16, g); c.position.y = i * seg + seg / 2;
  }
  return new THREE.Vector3(x, h + 1, z);
}

function heapMesh(parent: THREE.Object3D, r: number, color: string, x: number, z: number): THREE.Mesh {
  const g = new THREE.ConeGeometry(r, r * 0.55, 18, 3);
  const pos = g.attributes.position; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y > -r * 0.27) { pos.setX(i, pos.getX(i) * (1 + Math.sin(i * 3.1) * 0.08)); pos.setZ(i, pos.getZ(i) * (1 + Math.cos(i * 2.3) * 0.08)); } }
  g.translate(0, r * 0.275, 0); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true }));
  m.position.set(x, 0, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}

function headframe(parent: THREE.Object3D, x: number, z: number, spinners: THREE.Object3D[], color = 0x3d4f63) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  const steel = mat(color, 0.6, 0.6);
  for (const [lx, lz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) { const leg = box(0.6, 34, 0.6, steel, lx * 0.6, 17, lz * 0.6, g); leg.rotation.z = -lx * 0.006; }
  for (let y = 4; y < 34; y += 5) { box(5.5, 0.35, 0.35, steel, 0, y, 2.4, g); box(5.5, 0.35, 0.35, steel, 0, y, -2.4, g); box(0.35, 0.35, 5.5, steel, 2.4, y, 0, g); box(0.35, 0.35, 5.5, steel, -2.4, y, 0, g); }
  // Strebe zum Maschinenhaus
  const strut = box(0.8, 36, 0.8, steel, -9, 16, 0, g); strut.rotation.z = -0.42;
  box(7, 1.2, 7, steel, 0, 34.5, 0, g);
  for (const zz of [-1.6, 1.6]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.18, 6, 24), mat(0x8a2a22, 0.5, 0.6)); wheel.position.set(0, 36.5, zz); g.add(wheel);
    for (let k = 0; k < 4; k++) { const sp = box(5.2, 0.12, 0.12, mat(0x8a2a22, 0.5, 0.6)); sp.rotation.z = k * Math.PI / 4; wheel.add(sp); }
    spinners.push(wheel);
  }
  return g;
}

function conveyorIncline(parent: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  const d = to.clone().sub(from); const L = d.length();
  const b = box(L, 1.2, 2.2, mat(0x6a6e72, 0.7, 0.5)); b.position.copy(from).add(to).multiplyScalar(0.5);
  b.rotation.order = 'YZX'; b.rotation.y = Math.atan2(-d.z, d.x); b.rotation.z = Math.asin(d.y / L); parent.add(b);
  for (let i = 1; i < 4; i++) { const p = from.clone().lerp(to, i / 4); const leg = box(0.4, p.y, 0.4, M.steel(), p.x, p.y / 2, p.z, parent); void leg; }
}

function coolingTower(parent: THREE.Object3D, x: number, z: number, h: number, r: number) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; const y = t * h; const rr = r * (0.62 + 0.38 * Math.pow((t - 0.72) / 0.72, 2)); pts.push(new THREE.Vector2(rr, y)); }
  const g = new THREE.LatheGeometry(pts, 40);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xb9b6ad, roughness: 0.95, side: THREE.DoubleSide }));
  m.position.set(x, 0, z); m.castShadow = m.receiveShadow = true; parent.add(m);
  return new THREE.Vector3(x, h, z);
}

export function industryModel(model: string): BuildingModel {
  const group = new THREE.Group();
  const heaps: Heap[] = [], emitters: Emitter[] = [], spinners: THREE.Object3D[] = [], nightMats: THREE.MeshStandardMaterial[] = [];
  const ground = (l: number, w: number, color = 0x6b665c) => { const m = new THREE.Mesh(new THREE.BoxGeometry(l, 0.6, w), mat(color, 1, 0)); m.position.y = -0.2; m.receiveShadow = true; group.add(m); };
  switch (model) {
    case 'coal_mine': case 'iron_mine': {
      const ore = model === 'coal_mine' ? '#1d1d20' : '#7a3e28';
      ground(110, 80, model === 'coal_mine' ? 0x4a4640 : 0x6a5040);
      headframe(group, -20, -12, spinners, model === 'coal_mine' ? 0x3d4f63 : 0x5a4a3a);
      hall(group, 18, 14, 10, 0x8c4a36, -40, -12, nightMats, 0x40444a);
      hall(group, 22, 16, 18, 0x7a7870, 14, -18, nightMats);
      conveyorIncline(group, new THREE.Vector3(-17, 12, -10), new THREE.Vector3(6, 20, -16));
      conveyorIncline(group, new THREE.Vector3(24, 14, -12), new THREE.Vector3(38, 6, 8));
      hall(group, 14, 10, 6, 0x9a8f7a, -40, 18, nightMats);
      emitters.push({ pos: chimney(group, 26, 1.4, -48, -24, false), kind: 'smoke', scale: 0.6 });
      heapMesh(group, 26, model === 'coal_mine' ? '#2a2826' : '#5c3a2a', 38, -28); // Halde
      const h = heapMesh(group, 14, ore, 36, 18); heaps.push({ mesh: h, good: model === 'coal_mine' ? 'coal' : 'iron_ore', source: 'out', base: 0 });
      emitters.push({ pos: new THREE.Vector3(36, 6, 18), kind: 'dust', scale: 1 });
      break;
    }
    case 'power_plant': {
      ground(150, 110, 0x77736a);
      hall(group, 60, 26, 22, 0x9aa1a6, -10, -28, nightMats, 0x4b5258);
      hall(group, 26, 26, 42, 0x8f8c86, 30, -28, nightMats, 0x4b5258);
      emitters.push({ pos: chimney(group, 88, 3.2, 52, -40), kind: 'smoke', scale: 1.4 });
      emitters.push({ pos: coolingTower(group, -42, 24, 52, 21), kind: 'steam', scale: 2.4 });
      emitters.push({ pos: coolingTower(group, 4, 26, 52, 21), kind: 'steam', scale: 2.4 });
      const h = heapMesh(group, 16, '#1f1f22', 50, 30); heaps.push({ mesh: h, good: 'coal', source: 'in', base: 0 });
      conveyorIncline(group, new THREE.Vector3(48, 6, 22), new THREE.Vector3(32, 30, -14));
      // Umspannwerk
      for (let i = 0; i < 4; i++) { box(3, 4, 3, mat(0x5d6670, 0.6, 0.6), -66 + i * 6, 2, -48, group); }
      for (let i = 0; i < 3; i++) { const p = box(0.4, 14, 0.4, M.steel(), -66 + i * 9, 7, -40, group); void p; }
      break;
    }
    case 'steel_mill': {
      ground(170, 110, 0x5e5850);
      const bf = cyl(7, 9, 38, mat(0x4a3a32, 0.7, 0.6), 20, group); bf.position.set(-30, 19, -10);
      const top = cyl(3, 6, 10, mat(0x3a3a3a, 0.6, 0.6), 16, group); top.position.set(-30, 43, -10);
      for (const x of [-52, -46]) { const st = cyl(5, 5, 32, mat(0x6b6158, 0.7, 0.5), 16, group); st.position.set(x, 16, 14); }
      hall(group, 70, 30, 20, 0x6d6a66, 30, -15, nightMats, 0x3f4348);
      hall(group, 50, 24, 14, 0x7d7a76, 30, 28, nightMats, 0x3f4348);
      emitters.push({ pos: chimney(group, 70, 2.6, 66, -42), kind: 'smoke', scale: 1.2 });
      emitters.push({ pos: chimney(group, 55, 2.0, 58, -42), kind: 'smoke', scale: 1 });
      emitters.push({ pos: new THREE.Vector3(-30, 48, -10), kind: 'steam', scale: 1.2 });
      emitters.push({ pos: new THREE.Vector3(10, 6, -15), kind: 'glow', scale: 1 });
      heaps.push({ mesh: heapMesh(group, 12, '#7a3e28', -60, -40), good: 'iron_ore', source: 'in', base: 0 });
      heaps.push({ mesh: heapMesh(group, 10, '#1d1d20', -40, -42), good: 'coal', source: 'in', base: 0 });
      break;
    }
    case 'forest': {
      ground(90, 70, 0x4d4a32);
      hall(group, 16, 10, 6, 0x7a5a3a, -25, -20, nightMats, 0x3a3a3a);
      const logs = new THREE.Group(); group.add(logs);
      for (let i = 0; i < 40; i++) { const lg = cyl(0.4, 0.4, 12, mat(0x6e4c2c, 0.9, 0), 7, logs); lg.rotation.z = Math.PI / 2; lg.position.set(10, 0.4 + Math.floor(i / 8) * 0.75, -10 + (i % 8) * 0.85 + (Math.floor(i / 8) % 2) * 0.4); }
      heaps.push({ mesh: logs, good: 'wood', source: 'out', base: 0 });
      break;
    }
    case 'sawmill': {
      ground(110, 80, 0x5f584a);
      hall(group, 46, 22, 10, 0x8b6a48, -10, -14, nightMats, 0x4a4038, true);
      hall(group, 20, 14, 8, 0x9a7a58, 30, -20, nightMats);
      emitters.push({ pos: chimney(group, 24, 1.2, 38, -32, false), kind: 'smoke', scale: 0.5 });
      const logs = new THREE.Group(); group.add(logs);
      for (let i = 0; i < 30; i++) { const lg = cyl(0.4, 0.4, 12, mat(0x6e4c2c, 0.9, 0), 7, logs); lg.rotation.z = Math.PI / 2; lg.position.set(-30, 0.4 + Math.floor(i / 6) * 0.75, 18 + (i % 6) * 0.85); }
      heaps.push({ mesh: logs, good: 'wood', source: 'in', base: 0 });
      const planks = new THREE.Group(); group.add(planks);
      for (let i = 0; i < 12; i++) box(6, 1.2, 1.4, mat(0xd2a66a, 0.85, 0), 10 + (i % 4) * 7, 0.6 + Math.floor(i / 4) * 1.25, 22, planks);
      heaps.push({ mesh: planks, good: 'planks', source: 'out', base: 0 });
      break;
    }
    default: {
      ground(140, 100, 0x6f6b63);
      hall(group, 60, 36, 14, 0x8b8f94, -10, -10, nightMats, 0x50565c, true);
      hall(group, 30, 20, 10, 0x9c9a94, 40, 20, nightMats);
      emitters.push({ pos: chimney(group, 40, 1.6, 50, -35), kind: 'smoke', scale: 0.8 });
    }
  }
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group, heaps, emitters, spinners, nightMats };
}

/** Güterbahnhof: Ladestraße, Verladesilo über Gleis, Lagerfläche mit Halden, Dienstgebäude, Beleuchtung. */
export function stationModel(tracks: number, length: number): BuildingModel & { lamps: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const nightMats: THREE.MeshStandardMaterial[] = [];
  const heaps: Heap[] = [];
  const latBase = (tracks - 1) / 2 * 5;
  // Ladestraße / Lagerfläche (+z Seite)
  const yard = box(length, 0.5, 18, mat(0x8b867c, 0.95, 0), 0, 0.0, latBase + 12, group); yard.receiveShadow = true;
  const edge = box(length, 1.0, 0.6, M.concreteDark(), 0, 0.25, latBase + 3.2, group); void edge;
  // Verladesilo (Bunker über den Gleisen)
  const siloX = length * 0.18;
  const steel = mat(0x5a6470, 0.6, 0.6);
  const silo = new THREE.Group(); silo.position.x = siloX; group.add(silo);
  const span = tracks * 5 + 4;
  for (const z of [-span / 2 + latBase * 0, span / 2]) for (const x of [-4, 4]) box(0.7, 14, 0.7, steel, x, 7, z - (z < 0 ? 0 : 0) + (z < 0 ? -latBase : latBase) * 0, silo);
  const bunker = box(9, 7, span, mat(0x6f7378, 0.7, 0.5), 0, 15.5, 0, silo);
  void bunker;
  for (let k = 0; k < tracks; k++) { const chute = cyl(0.6, 1.4, 2.5, M.darkSteel(), 8, silo); chute.position.set(0, 10.8, (k - (tracks - 1) / 2) * 5); }
  conveyorIncline(group, new THREE.Vector3(siloX + 4, 17, 0), new THREE.Vector3(siloX + 26, 2, latBase + 12));
  // Halden für Waren (werden dynamisch skaliert)
  const slots = [-length * 0.3, -length * 0.05, length * 0.35];
  slots.forEach((x, i) => heaps.push({ mesh: heapMesh(group, 8, '#333', x, latBase + 13), good: `slot${i}`, source: 'station', base: 0 }));
  // Dienstgebäude
  const wm = windowMat(0xb5a48a, 2, 1); nightMats.push(wm);
  box(14, 7, 9, wm, -length / 2 + 14, 3.5, latBase + 26, group);
  const r = box(15, 0.4, 10, mat(0x7a3a2a, 0.8, 0.2), -length / 2 + 14, 7.2, latBase + 26, group); r.rotation.x = 0.02;
  // Lampen
  const lamps = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffd8a0, emissiveIntensity: 0 });
  for (let x = -length / 2 + 10; x < length / 2; x += 30) {
    const p = cyl(0.12, 0.15, 9, M.steel(), 6, group); p.position.set(x, 4.5, latBase + 4.5);
    const l = box(1.2, 0.25, 0.5, lamps, x, 9, latBase + 4.0, group); void l;
  }
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group, heaps, emitters: [], spinners: [], nightMats, lamps };
}
