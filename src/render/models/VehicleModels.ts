/**
 * Prozedurale 3D-Modelle für Lokomotiven und Güterwagen.
 * Lokales Koordinatensystem: +x = Fahrzeugfront, y = oben (0 = Schienenoberkante), z = seitlich.
 * Austauschbar gegen glTF-Modelle (gleiche Schnittstelle VehicleModel).
 */
import * as THREE from 'three';
import { LocoDef, vehicleDef, WagonDef } from '../../sim/train/Vehicles';
import { GOODS } from '../../sim/economy/Goods';
import { box, cyl, extrudeX, M, mat, shapeFrom } from './common';

export interface VehicleModel {
  root: THREE.Group;
  body: THREE.Group;
  bogies: THREE.Group[];
  bogieOffset: number;
  wheels: THREE.Mesh[];
  wheelRadius: number;
  cargo?: THREE.Object3D;
  lights: THREE.Mesh[];
  pantographs: THREE.Object3D[];
  exhaust: THREE.Vector3 | null;
  rods?: THREE.Object3D[];
  length: number;
  setCargo(fill: number, good: string | null): void;
}

const WHEEL_R = 0.46;

function bogie(wheelbase: number, r = WHEEL_R): { g: THREE.Group; wheels: THREE.Mesh[] } {
  const g = new THREE.Group(); const wheels: THREE.Mesh[] = [];
  const frame = mat(0x23252a, 0.7, 0.5);
  box(wheelbase + 1.2, 0.5, 2.2, frame, 0, r + 0.15, 0, g);
  box(wheelbase * 0.5, 0.35, 2.5, frame, 0, r + 0.3, 0, g);
  for (const x of [-wheelbase / 2, wheelbase / 2]) {
    for (const z of [-0.72, 0.72]) {
      const w = cyl(r, r, 0.14, M.steel(), 14, g); w.rotation.x = Math.PI / 2; w.position.set(x, r, z); wheels.push(w);
      box(r * 1.6, 0.16, 0.12, frame, 0, 0, 0, w);
    }
    const axle = cyl(0.09, 0.09, 1.6, M.darkSteel(), 6, g); axle.rotation.x = Math.PI / 2; axle.position.set(x, r, 0);
    for (const z of [-1.05, 1.05]) { const s = cyl(0.14, 0.14, 0.45, mat(0x3a3d42, 0.5, 0.6), 8, g); s.position.set(x, r + 0.55, z); }
  }
  return { g, wheels };
}

function base(length: number, bogieOffset: number, wb = 2.6) {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const b1 = bogie(wb), b2 = bogie(wb);
  b1.g.position.x = bogieOffset; b2.g.position.x = -bogieOffset;
  root.add(b1.g, b2.g);
  for (const sx of [1, -1]) {
    for (const z of [-0.88, 0.88]) { const p = cyl(0.2, 0.2, 0.55, M.steel(), 10, body); p.rotation.z = Math.PI / 2; p.position.set(sx * (length / 2 - 0.1), 1.05, z); }
    box(0.2, 0.55, 2.7, mat(0x1e1e1e, 0.8, 0.3), sx * (length / 2 - 0.45), 1.05, 0, body);
  }
  return { root, body, bogies: [b1.g, b2.g], wheels: [...b1.wheels, ...b2.wheels] };
}

function headlight(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff2c8, emissiveIntensity: 0.2 }));
  m.position.set(x, y, z); m.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2; parent.add(m); return m;
}
const noCargo = { setCargo() {} };

function dieselFreight(d: LocoDef): VehicleModel {
  const L = d.length, bo = L / 2 - 3.6;
  const b = base(L, bo);
  const liv = mat(d.color, 0.45, 0.35), acc = mat(d.accent, 0.5, 0.3), roofM = mat(0x3c3f44, 0.6, 0.5), grille = mat(0x2b2b2b, 0.8, 0.5);
  const lights: THREE.Mesh[] = [];
  box(L - 0.6, 0.35, 2.9, M.darkSteel(), 0, 1.35, 0, b.body);
  box(L * 0.35, 0.95, 2.4, M.black(), 0, 1.0, 0, b.body);
  const hoodL = L - 2 * 3.3;
  box(hoodL, 2.55, 2.75, liv, 0, 2.82, 0, b.body);
  box(hoodL + 0.02, 0.32, 2.78, acc, 0, 2.0, 0, b.body);
  for (let i = 0; i < 6; i++) for (const z of [1.39, -1.39]) box(1.1, 1.0, 0.04, grille, -hoodL / 2 + 1.4 + i * (hoodL - 2.8) / 5, 3.2, z, b.body);
  box(hoodL - 1, 0.25, 2.3, roofM, 0, 4.2, 0, b.body);
  for (const x of [-2.5, -4.4]) { const f = cyl(0.65, 0.65, 0.2, M.darkSteel(), 16, b.body); f.position.set(x, 4.35, 0); }
  const exh = cyl(0.22, 0.25, 0.5, M.black(), 10, b.body); exh.position.set(1.6, 4.45, 0);
  for (const sx of [1, -1]) {
    const cab = new THREE.Group(); cab.position.x = sx * (L / 2 - 1.85); b.body.add(cab);
    extrudeX(shapeFrom([[-1.45, 1.55], [1.45, 1.55], [1.45, 3.7], [1.2, 4.35], [-1.2, 4.35], [-1.45, 3.7]]), 2.6, liv, cab);
    box(2.62, 0.32, 2.92, acc, 0, 2.0, 0, cab);
    const ws = box(0.06, 0.95, 2.4, M.glass(), sx * 1.33, 3.55, 0, cab); ws.rotation.z = sx * 0.12;
    box(1.2, 0.8, 0.05, M.glass(), 0, 3.55, 1.46, cab); box(1.2, 0.8, 0.05, M.glass(), 0, 3.55, -1.46, cab);
    box(0.08, 0.25, 2.9, acc, sx * 1.32, 1.75, 0, cab);
    lights.push(headlight(cab, sx * 1.34, 2.4, 0.95), headlight(cab, sx * 1.34, 2.4, -0.95), headlight(cab, sx * 1.34, 4.05, 0));
    for (const z of [-1.5, 1.5]) { const h = cyl(0.03, 0.03, 1.4, M.steel(), 5, cab); h.position.set(sx * 1.2, 2.6, z); }
  }
  return { ...b, ...noCargo, bogieOffset: bo, wheelRadius: WHEEL_R, lights, pantographs: [], exhaust: new THREE.Vector3(1.6, 4.7, 0), length: L };
}

function pantograph(): THREE.Group {
  const g = new THREE.Group(); const m = mat(0x8a8f96, 0.4, 0.8);
  const arm1 = box(1.6, 0.06, 0.06, m, -0.4, 0.35, 0.5, g); arm1.rotation.z = 0.5;
  const arm2 = box(1.6, 0.06, 0.06, m, -0.4, 0.35, -0.5, g); arm2.rotation.z = 0.5;
  box(0.4, 0.06, 2.0, mat(0x3a3a3a, 0.6, 0.6), 0, 0.72, 0, g);
  return g;
}

function electric(d: LocoDef): VehicleModel {
  const L = d.length, bo = L / 2 - 3.4;
  const b = base(L, bo);
  const liv = mat(d.color, 0.4, 0.35), acc = mat(d.accent, 0.5, 0.3);
  const lights: THREE.Mesh[] = [];
  box(L - 0.6, 0.35, 2.9, M.darkSteel(), 0, 1.35, 0, b.body);
  extrudeX(shapeFrom([[-1.5, 1.55], [1.5, 1.55], [1.5, 3.9], [1.25, 4.35], [-1.25, 4.35], [-1.5, 3.9]]), L - 1.6, liv, b.body);
  box(L - 1.58, 0.35, 3.02, acc, 0, 2.05, 0, b.body);
  for (let i = 0; i < 5; i++) for (const z of [1.51, -1.51]) box(1.2, 0.7, 0.04, i % 2 ? M.glass() : mat(0x3a3e44, 0.7, 0.5), -L / 2 + 4 + i * (L - 8) / 4, 3.35, z, b.body);
  for (const sx of [1, -1]) {
    box(0.6, 2.5, 2.9, liv, sx * (L / 2 - 0.9), 2.8, 0, b.body);
    const ws = box(0.06, 0.9, 2.5, M.glass(), sx * (L / 2 - 0.58), 3.55, 0, b.body); ws.rotation.z = sx * 0.18;
    lights.push(headlight(b.body, sx * (L / 2 - 0.58), 2.3, 0.95), headlight(b.body, sx * (L / 2 - 0.58), 2.3, -0.95), headlight(b.body, sx * (L / 2 - 0.58), 4.1, 0));
  }
  box(L - 6, 0.3, 1.6, mat(0x50555c, 0.5, 0.6), 0, 4.5, 0, b.body);
  const pans: THREE.Object3D[] = [];
  for (const sx of [1, -1]) { const p = pantograph(); p.position.set(sx * (L / 2 - 4.2), 4.45, 0); b.body.add(p); pans.push(p); }
  for (let i = 0; i < 4; i++) { const ins = cyl(0.12, 0.12, 0.35, mat(0xc04030, 0.5, 0.1), 8, b.body); ins.position.set(-3 + i * 2, 4.75, 0.5); }
  return { ...b, ...noCargo, bogieOffset: bo, wheelRadius: WHEEL_R, lights, pantographs: pans, exhaust: null, length: L };
}

function steam(d: LocoDef): VehicleModel {
  const L = d.length; const bo = L / 2 - 3;
  const b = base(L, bo, 2.4);
  b.bogies.forEach((x) => (x.visible = false));
  b.wheels.length = 0;
  const blk = mat(d.color, 0.55, 0.45), red = mat(d.accent, 0.6, 0.2), brass = mat(0xc9a04a, 0.3, 0.9);
  const lights: THREE.Mesh[] = [];
  box(L - 0.4, 0.5, 2.6, red, 0, 1.25, 0, b.body);
  const fx = L / 2;
  const boiler = cyl(0.95, 0.95, 9.5, blk, 24, b.body); boiler.rotation.z = Math.PI / 2; boiler.position.set(fx - 6.5, 2.9, 0);
  const smokebox = cyl(1.0, 1.0, 1.6, M.black(), 24, b.body); smokebox.rotation.z = Math.PI / 2; smokebox.position.set(fx - 1.6, 2.9, 0);
  const chimney = cyl(0.32, 0.38, 1.1, M.black(), 12, b.body); chimney.position.set(fx - 1.6, 4.3, 0);
  const dome = cyl(0.45, 0.55, 0.7, brass, 14, b.body); dome.position.set(fx - 5.5, 4.0, 0);
  const dome2 = cyl(0.4, 0.5, 0.6, blk, 14, b.body); dome2.position.set(fx - 3.6, 3.95, 0);
  for (const z of [-1.3, 1.3]) box(9, 0.08, 0.5, blk, fx - 6, 1.85, z, b.body);
  box(2.6, 2.6, 2.9, blk, fx - 11.9, 3.0, 0, b.body);
  box(2.9, 0.18, 3.2, M.black(), fx - 11.9, 4.4, 0, b.body);
  for (const z of [1.46, -1.46]) box(0.9, 0.7, 0.04, M.glass(), fx - 11.6, 3.6, z, b.body);
  box(7.2, 2.4, 2.9, blk, -L / 2 + 3.8, 2.75, 0, b.body);
  box(5.5, 0.6, 2.4, M.coal(), -L / 2 + 4.2, 4.1, 0, b.body);
  const rods: THREE.Object3D[] = [];
  const dr = 0.82;
  for (let i = 0; i < 4; i++) for (const z of [-1.0, 1.0]) {
    const w = cyl(dr, dr, 0.16, red, 20, b.root); w.rotation.x = Math.PI / 2; w.position.set(fx - 4 - i * 1.85, dr, z); b.wheels.push(w);
    box(dr * 1.8, 0.18, 0.1, blk, 0, 0, 0, w);
  }
  for (const z of [-1.12, 1.12]) rods.push(box(5.8, 0.14, 0.08, M.steel(), fx - 6.8, dr, z, b.root));
  for (const x of [fx - 1.4, -L / 2 + 1.6, -L / 2 + 3.3, -L / 2 + 5.4]) for (const z of [-0.72, 0.72]) { const w = cyl(0.45, 0.45, 0.14, M.steel(), 12, b.root); w.rotation.x = Math.PI / 2; w.position.set(x, 0.45, z); b.wheels.push(w); }
  for (const z of [-1.15, 1.15]) { const c = cyl(0.38, 0.38, 1.2, blk, 12, b.body); c.rotation.z = Math.PI / 2; c.position.set(fx - 2.4, 1.3, z); }
  lights.push(headlight(b.body, fx - 0.7, 3.95, 0), headlight(b.body, fx - 0.6, 1.8, 0.9), headlight(b.body, fx - 0.6, 1.8, -0.9));
  return { ...b, ...noCargo, bogieOffset: bo, wheelRadius: 0.5, lights, pantographs: [], exhaust: new THREE.Vector3(fx - 1.6, 5.0, 0), length: L, rods };
}

function shunter(d: LocoDef): VehicleModel {
  const L = d.length, bo = L / 2 - 2.4;
  const b = base(L, bo, 2.0);
  const liv = mat(d.color, 0.5, 0.3), acc = mat(d.accent, 0.6, 0.3);
  box(L - 0.6, 0.35, 2.8, M.darkSteel(), 0, 1.35, 0, b.body);
  box(L * 0.55, 2.0, 2.2, liv, L * 0.18, 2.55, 0, b.body);
  box(2.6, 2.9, 2.8, liv, -L / 2 + 2.3, 3.0, 0, b.body);
  box(2.8, 0.2, 3.0, acc, -L / 2 + 2.3, 4.5, 0, b.body);
  for (const z of [1.41, -1.41]) box(1.4, 0.8, 0.04, M.glass(), -L / 2 + 2.3, 3.6, z, b.body);
  const exh = cyl(0.15, 0.18, 0.5, M.black(), 8, b.body); exh.position.set(L * 0.3, 3.8, 0);
  const lights = [headlight(b.body, L / 2 - 0.3, 2.2, 0.8), headlight(b.body, L / 2 - 0.3, 2.2, -0.8), headlight(b.body, -L / 2 + 0.3, 2.2, 0.8)];
  return { ...b, ...noCargo, bogieOffset: bo, wheelRadius: WHEEL_R, lights, pantographs: [], exhaust: new THREE.Vector3(L * 0.3, 4.1, 0), length: L };
}

function hopper(d: WagonDef): VehicleModel {
  const L = d.length, bo = L / 2 - 2.2;
  const b = base(L, bo, 1.9);
  const body = mat(d.color, 0.75, 0.35), rib = mat(0x3a2e24, 0.8, 0.3);
  box(L - 0.6, 0.35, 2.6, M.darkSteel(), 0, 1.3, 0, b.body);
  const shape = shapeFrom([[-1.0, 1.4], [1.0, 1.4], [1.5, 2.3], [1.55, 4.0], [-1.55, 4.0], [-1.5, 2.3]]);
  const hole = new THREE.Path(); hole.moveTo(-1.38, 2.35); hole.lineTo(-0.88, 1.6); hole.lineTo(0.88, 1.6); hole.lineTo(1.38, 2.35); hole.lineTo(1.43, 4.0); hole.lineTo(-1.43, 4.0); hole.closePath();
  shape.holes.push(hole);
  extrudeX(shape, L - 1.2, body, b.body);
  box(L - 1.3, 0.1, 2.0, body, 0, 1.6, 0, b.body);
  for (const sx of [1, -1]) box(0.12, 2.6, 3.1, body, sx * (L / 2 - 0.6), 2.7, 0, b.body);
  for (let i = 0; i <= 6; i++) for (const z of [1.57, -1.57]) box(0.12, 2.5, 0.08, rib, -L / 2 + 0.9 + i * (L - 1.8) / 6, 2.75, z, b.body);
  for (const x of [-L / 4, L / 4]) box(1.4, 0.5, 1.6, M.darkSteel(), x, 1.25, 0, b.body);
  const heapMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.95 });
  const heap = extrudeX(shapeFrom([[-1.45, 0], [1.45, 0], [1.4, 0.35], [0.9, 0.85], [0, 1.05], [-0.9, 0.85], [-1.4, 0.35]]), L - 1.5, heapMat, b.body);
  heap.visible = false;
  return {
    ...b, bogieOffset: bo, wheelRadius: WHEEL_R, lights: [], pantographs: [], exhaust: null, length: L, cargo: heap,
    setCargo(fill, good) {
      heap.visible = fill > 0.01;
      heap.position.y = 1.75 + 1.95 * fill; heap.scale.y = 0.4 + 0.8 * fill;
      if (good) heapMat.color.set(GOODS[good]?.color ?? '#222');
    },
  };
}

function timberWagon(d: WagonDef): VehicleModel {
  const L = d.length, bo = L / 2 - 2.2;
  const b = base(L, bo, 1.9);
  box(L - 0.4, 0.45, 2.7, mat(d.color, 0.7, 0.4), 0, 1.4, 0, b.body);
  for (let i = 0; i < 5; i++) for (const z of [-1.3, 1.3]) box(0.15, 2.2, 0.15, M.darkSteel(), -L / 2 + 1 + i * (L - 2) / 4, 2.7, z, b.body);
  const logs = new THREE.Group(); b.body.add(logs);
  const lm = mat(0x7a5532, 0.9, 0), endM = mat(0xc9a06a, 0.9, 0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - (r % 2); c++) {
    const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, L - 1.4, 8), [lm, endM, endM]);
    lg.rotation.z = Math.PI / 2; lg.position.set(0, 1.95 + r * 0.55, -0.95 + c * 0.63 + (r % 2) * 0.32); lg.castShadow = true; logs.add(lg);
  }
  return {
    ...b, bogieOffset: bo, wheelRadius: WHEEL_R, lights: [], pantographs: [], exhaust: null, length: L, cargo: logs,
    setCargo(fill) { logs.children.forEach((c, i) => (c.visible = i < Math.round(fill * logs.children.length))); },
  };
}

function tankWagon(d: WagonDef): VehicleModel {
  const L = d.length, bo = L / 2 - 2.2; const b = base(L, bo, 1.9);
  const tm = mat(d.color, 0.35, 0.6);
  box(L - 0.5, 0.35, 2.5, M.darkSteel(), 0, 1.3, 0, b.body);
  const tank = cyl(1.45, 1.45, L - 1.5, tm, 24, b.body); tank.rotation.z = Math.PI / 2; tank.position.y = 3.0;
  for (const sx of [1, -1]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(1.45, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), tm); cap.scale.y = 0.3; cap.rotation.z = -sx * Math.PI / 2; cap.position.set(sx * (L - 1.5) / 2, 3.0, 0); b.body.add(cap); }
  const dome = cyl(0.5, 0.5, 0.5, tm, 12, b.body); dome.position.set(0, 4.6, 0);
  return { ...b, ...noCargo, bogieOffset: bo, wheelRadius: WHEEL_R, lights: [], pantographs: [], exhaust: null, length: L };
}

function boxWagon(d: WagonDef): VehicleModel {
  const L = d.length, bo = L / 2 - 2.3; const b = base(L, bo, 1.9);
  box(L - 0.5, 0.35, 2.7, M.darkSteel(), 0, 1.3, 0, b.body);
  box(L - 0.6, 2.7, 2.85, mat(d.color, 0.8, 0.2), 0, 2.85, 0, b.body);
  const roofG = new THREE.CylinderGeometry(3.4, 3.4, L - 0.4, 24, 1, false, -0.45, 0.9); roofG.rotateZ(Math.PI / 2);
  const roof = new THREE.Mesh(roofG, mat(0x55585c, 0.6, 0.5)); roof.position.y = 0.95; b.body.add(roof);
  for (const z of [1.44, -1.44]) box(3.2, 2.4, 0.05, mat(0x5c2219, 0.8, 0.3), 0, 2.85, z, b.body);
  return { ...b, ...noCargo, bogieOffset: bo, wheelRadius: WHEEL_R, lights: [], pantographs: [], exhaust: null, length: L };
}

function flatWagon(d: WagonDef): VehicleModel {
  const L = d.length, bo = L / 2 - 2.2; const b = base(L, bo, 1.9);
  box(L - 0.4, 0.45, 2.8, mat(d.color, 0.75, 0.4), 0, 1.4, 0, b.body);
  const load = new THREE.Group(); b.body.add(load);
  for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.38, 8, 16), mat(0x9aa4ae, 0.35, 0.85)); c.position.set(-L / 2 + 2.5 + i * (L - 5) / 3, 2.6, 0); load.add(c); }
  return { ...b, bogieOffset: bo, wheelRadius: WHEEL_R, lights: [], pantographs: [], exhaust: null, length: L, cargo: load, setCargo(fill) { load.children.forEach((c, i) => (c.visible = i < Math.round(fill * 4))); } };
}

export function createVehicleModel(defId: string): VehicleModel {
  const d = vehicleDef(defId);
  let m: VehicleModel;
  if (d.kind === 'loco') m = d.model === 'electric' ? electric(d) : d.model === 'steam' ? steam(d) : d.model === 'shunter' ? shunter(d) : dieselFreight(d);
  else m = d.model === 'hopper' ? hopper(d) : d.model === 'flat_timber' ? timberWagon(d) : d.model === 'tank' ? tankWagon(d) : d.model === 'box' ? boxWagon(d) : flatWagon(d);
  m.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return m;
}
