/**
 * Darstellung von Industrien, Bahnhöfen, Förderbändern, Städten und Stromleitungen.
 * Liest den Simulationszustand und visualisiert Lagerbestände (Halden), Produktion (Rauch/Dampf) und Warenflüsse.
 */
import * as THREE from 'three';
import { Rng } from '../core/math';
import { GOODS } from '../sim/economy/Goods';
import { Industry } from '../sim/economy/Industry';
import { Station } from '../sim/economy/Station';
import { Town } from '../sim/economy/Town';
import { World } from '../sim/World';
import { box, cyl, M, mat } from './models/common';
import { BuildingModel, industryModel, stationModel } from './models/BuildingModels';
import { Particles } from './Particles';
import { sweep } from './TrackView';
import { windowTexture } from './textures';

interface Conveyor { st: number; ind: number; items: THREE.InstancedMesh; from: THREE.Vector3; to: THREE.Vector3; phase: number; group: THREE.Group; mat: THREE.MeshStandardMaterial }

export class WorldView {
  group = new THREE.Group();
  private inds = new Map<number, BuildingModel>();
  private stations = new Map<number, BuildingModel & { lamps: THREE.MeshStandardMaterial }>();
  private conveyors: Conveyor[] = [];
  private towns = new Map<number, { group: THREE.Group; version: number; win: THREE.MeshStandardMaterial; cars: { mesh: THREE.InstancedMesh; paths: { a: THREE.Vector3; b: THREE.Vector3; t: number; sp: number }[] }; lights: THREE.MeshStandardMaterial }>();
  private powerLines = new THREE.Group();
  private time = 0;

  constructor(private world: World, private particles: Particles) {
    this.group.add(this.powerLines);
    world.bus.on('industryAdded', (i) => { this.addIndustry(i); this.rebuildConveyors(); this.rebuildPowerLines(); });
    world.bus.on('stationAdded', (s) => { this.addStation(s); this.rebuildConveyors(); });
    world.bus.on('stationRemoved', (s) => { const v = this.stations.get(s.id); if (v) this.group.remove(v.group); this.stations.delete(s.id); this.rebuildConveyors(); });
    this.rebuildAll();
  }

  rebuildAll() {
    this.inds.forEach((v) => this.group.remove(v.group)); this.inds.clear();
    this.stations.forEach((v) => this.group.remove(v.group)); this.stations.clear();
    this.towns.forEach((v) => this.group.remove(v.group)); this.towns.clear();
    this.world.industries.forEach((i) => this.addIndustry(i));
    this.world.stations.forEach((s) => this.addStation(s));
    this.rebuildConveyors(); this.rebuildPowerLines();
  }

  private addIndustry(i: Industry) {
    const m = industryModel(i.type.model);
    m.group.position.set(i.pos.x, i.pos.y, i.pos.z); m.group.rotation.y = -i.angle;
    m.group.userData.industryId = i.id; m.group.traverse((o) => (o.userData.industryId = i.id));
    this.group.add(m.group); this.inds.set(i.id, m);
  }
  private addStation(s: Station) {
    const m = stationModel(s.tracks, s.platformLength);
    m.group.position.set(s.pos.x, s.pos.y + 0.05, s.pos.z); m.group.rotation.y = -s.angle;
    m.group.traverse((o) => (o.userData.stationId = s.id));
    this.group.add(m.group); this.stations.set(s.id, m);
  }

  private rebuildConveyors() {
    this.conveyors.forEach((c) => this.group.remove(c.group)); this.conveyors = [];
    for (const st of this.world.stations.values()) {
      const lat = { x: -Math.sin(st.angle), z: Math.cos(st.angle) };
      const yardOff = (st.tracks - 1) / 2 * 5 + 12;
      for (const id of st.industries) {
        const ind = this.world.industries.get(id); if (!ind) continue;
        const from = new THREE.Vector3(ind.pos.x, ind.pos.y + 5, ind.pos.z);
        const to = new THREE.Vector3(st.pos.x + lat.x * yardOff, st.pos.y + 5, st.pos.z + lat.z * yardOff);
        // Startpunkt an den Rand der Industriefläche schieben
        const dir = to.clone().sub(from); const L0 = dir.length(); dir.normalize();
        from.addScaledVector(dir, Math.min(L0 * 0.5, Math.min(ind.type.footprint.l, ind.type.footprint.w) * 0.45));
        const g = new THREE.Group();
        const L = from.distanceTo(to);
        const frame = box(L, 0.6, 1.8, mat(0x5d6168, 0.6, 0.6)); frame.position.copy(from).add(to).multiplyScalar(0.5); frame.position.y -= 0.6;
        frame.rotation.order = 'YZX'; frame.rotation.y = Math.atan2(-(to.z - from.z), to.x - from.x); frame.rotation.z = Math.asin((to.y - from.y) / L);
        g.add(frame);
        const roofM = box(L, 0.15, 2.4, mat(0x7b8086, 0.6, 0.5)); roofM.position.copy(frame.position).setY(frame.position.y + 1.6); roofM.rotation.copy(frame.rotation); g.add(roofM);
        for (let k = 0; k <= L; k += 14) {
          const p = from.clone().lerp(to, k / L); const gh = this.world.terrain.heightAt(p.x, p.z);
          const h = p.y - gh; if (h > 0.5) { const leg = box(0.35, h, 0.35, M.steel()); leg.position.set(p.x, gh + h / 2 - 0.6, p.z); g.add(leg); }
        }
        const n = Math.max(4, Math.floor(L / 3));
        const good = Object.keys(ind.type.recipe.outputs).find((x) => GOODS[x].cls !== 'grid') ?? Object.keys(ind.type.recipe.inputs)[0] ?? 'coal';
        const im = new THREE.MeshStandardMaterial({ color: GOODS[good]?.color ?? '#333', roughness: 0.9 });
        const items = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.45, 0), im, n);
        items.castShadow = true; g.add(items);
        this.group.add(g);
        this.conveyors.push({ st: st.id, ind: id, items, from, to, phase: 0, group: g, mat: im });
      }
    }
  }

  private rebuildPowerLines() {
    this.powerLines.clear();
    const pylonMat = mat(0x8a9096, 0.5, 0.7);
    const wireMat = new THREE.LineBasicMaterial({ color: 0x222222 });
    const plants = [...this.world.industries.values()].filter((i) => 'electricity' in i.type.recipe.outputs);
    for (const p of plants) for (const t of this.world.towns.values()) {
      const a = new THREE.Vector3(p.pos.x, 0, p.pos.z), b = new THREE.Vector3(t.center.x, 0, t.center.z);
      const L = a.distanceTo(b); if (L > 2600) continue;
      const n = Math.max(2, Math.ceil(L / 140));
      const tops: THREE.Vector3[][] = [[], []];
      const dir = b.clone().sub(a).normalize(); const side = new THREE.Vector3(-dir.z, 0, dir.x);
      for (let i = 1; i < n; i++) {
        const q = a.clone().lerp(b, i / n); q.y = this.world.terrain.heightAt(q.x, q.z);
        if (q.y < 0.5) continue;
        const pg = new THREE.Group(); pg.position.copy(q); pg.rotation.y = Math.atan2(dir.x, dir.z);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 2.2, 32, 4), pylonMat); mast.position.y = 16; mast.castShadow = true; pg.add(mast);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(14, 0.5, 0.5), pylonMat); arm.position.y = 27; pg.add(arm);
        this.powerLines.add(pg);
        for (const [k, s] of [[0, -6.5], [1, 6.5]] as const) tops[k].push(q.clone().addScaledVector(side, s).setY(q.y + 26.5));
      }
      for (const line of tops) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i < line.length - 1; i++) for (let k = 0; k <= 8; k++) { const f = k / 8; const v = line[i].clone().lerp(line[i + 1], f); v.y -= Math.sin(f * Math.PI) * 4; pts.push(v); }
        if (pts.length > 1) this.powerLines.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
      }
    }
  }

  private buildTown(t: Town) {
    const old = this.towns.get(t.id); if (old) this.group.remove(old.group);
    const g = new THREE.Group();
    const terrain = this.world.terrain;
    const win = new THREE.MeshStandardMaterial({ color: 0xffffff, map: windowTexture(false, 5), emissiveMap: windowTexture(true, 9), emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.85 });
    const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const bs = t.buildings.filter((b) => terrain.heightAt(b.x, b.z) > 0.8);
    const im = new THREE.InstancedMesh(unit, win, bs.length);
    const roofGeo = new THREE.CylinderGeometry(0.72, 0.72, 1, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 6).scale(1, 0.55, 1).translate(0, 0.16, 0);
    const houses = bs.filter((b) => b.kind === 'house');
    const roofs = new THREE.InstancedMesh(roofGeo, mat(0xffffff, 0.8, 0.1), houses.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    let hi = 0;
    bs.forEach((b, i) => {
      const y = terrain.heightAt(b.x, b.z) - 0.3;
      m4.compose(new THREE.Vector3(b.x, y, b.z), q.identity(), new THREE.Vector3(b.w, b.h, b.d)); im.setMatrixAt(i, m4);
      const palette = b.kind === 'tower' ? [0x9aa6b0, 0x7d8893, 0xb0b5ba] : b.kind === 'block' ? [0xc9b79a, 0xb8a58a, 0xd4c7b0, 0xa89a88] : [0xe6dccb, 0xd9c8a8, 0xcfb79a, 0xe8e2d6, 0xbfa58a];
      im.setColorAt(i, c.setHex(palette[Math.floor(b.hue * palette.length)]));
      if (b.kind === 'house') {
        m4.compose(new THREE.Vector3(b.x, y + b.h, b.z), q.identity(), new THREE.Vector3(b.w * 1.1, b.w * 0.9, b.d * 1.1)); roofs.setMatrixAt(hi, m4);
        roofs.setColorAt(hi++, c.setHex([0x8c3b2a, 0x6e3a2e, 0x4c4f55, 0x9a4a32][Math.floor(b.hue * 97) % 4]));
      }
    });
    im.castShadow = im.receiveShadow = true; roofs.castShadow = true;
    g.add(im, roofs);
    // Straßenraster
    const extent = Math.max(...bs.map((b) => Math.max(Math.abs(b.x - t.center.x), Math.abs(b.z - t.center.z))), 40) + 20;
    const roadMat = mat(0x3c3c3e, 0.95, 0);
    const lights = new THREE.MeshStandardMaterial({ color: 0xffeecc, emissive: 0xffc070, emissiveIntensity: 0 });
    const roadPaths: { a: THREE.Vector3; b: THREE.Vector3 }[] = [];
    for (let k = -Math.floor(extent / 34); k <= Math.floor(extent / 34); k++) {
      for (const axis of [0, 1]) {
        const pts: { p: { x: number; y: number; z: number }; t: { x: number; y: number; z: number } }[] = [];
        for (let s = -extent; s <= extent; s += 6) {
          const x = t.center.x + (axis ? k * 34 + 17 : s), z = t.center.z + (axis ? s : k * 34 + 17);
          const h = terrain.heightAt(x, z); if (h < 0.5) continue;
          pts.push({ p: { x, y: h + 0.12, z }, t: axis ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 } });
        }
        if (pts.length < 2) continue;
        const road = new THREE.Mesh(sweep(pts, [[-3.2, 0], [3.2, 0]]), roadMat); road.receiveShadow = true; g.add(road);
        roadPaths.push({ a: new THREE.Vector3(pts[0].p.x, pts[0].p.y + 0.6, pts[0].p.z), b: new THREE.Vector3(pts[pts.length - 1].p.x, pts[pts.length - 1].p.y + 0.6, pts[pts.length - 1].p.z) });
        for (let i = 0; i < pts.length; i += 5) { const l = box(0.4, 0.3, 0.4, lights, pts[i].p.x + (axis ? 3.6 : 0), pts[i].p.y + 6, pts[i].p.z + (axis ? 0 : 3.6), g); l.castShadow = false; const pole = cyl(0.08, 0.1, 6, M.steel(), 5, g); pole.position.set(pts[i].p.x + (axis ? 3.6 : 0), pts[i].p.y + 3, pts[i].p.z + (axis ? 0 : 3.6)); }
      }
    }
    // Autos
    const rng = new Rng(t.seed);
    const nCars = Math.min(80, Math.round(t.population / 60));
    const carMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(4.2, 1.5, 1.9).translate(0, 0.2, 0), mat(0xffffff, 0.35, 0.6), nCars);
    const paths = [];
    for (let i = 0; i < nCars && roadPaths.length; i++) { const r = rng.pick(roadPaths); paths.push({ a: r.a, b: r.b, t: rng.next(), sp: (rng.next() < 0.5 ? -1 : 1) * rng.range(0.02, 0.05) }); carMesh.setColorAt(i, c.setHSL(rng.next(), 0.5, 0.45)); }
    carMesh.castShadow = true; g.add(carMesh);
    this.group.add(g);
    this.towns.set(t.id, { group: g, version: t.version, win, cars: { mesh: carMesh, paths }, lights });
  }

  update(dt: number, simDt: number, night: number, camPos: THREE.Vector3) {
    this.time += dt;
    // Städte
    for (const t of this.world.towns.values()) {
      let v = this.towns.get(t.id);
      if (!v || v.version !== t.version) { this.buildTown(t); v = this.towns.get(t.id)!; }
      v.win.emissiveIntensity = night * 1.4 * (0.15 + 0.85 * t.powerSupply);
      v.lights.emissiveIntensity = night * 4 * (0.2 + 0.8 * t.powerSupply);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
      v.cars.paths.forEach((p, i) => {
        p.t += p.sp * simDt * 0.1; if (p.t > 1) p.t -= 1; if (p.t < 0) p.t += 1;
        const pos = p.a.clone().lerp(p.b, p.t); const d = p.b.clone().sub(p.a).normalize().multiplyScalar(Math.sign(p.sp));
        pos.addScaledVector(new THREE.Vector3(-d.z, 0, d.x), 1.6);
        pos.y = this.world.terrain.heightAt(pos.x, pos.z) + 0.6;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-d.z, d.x));
        m4.compose(pos, q, new THREE.Vector3(1, 1, 1)); v.cars.mesh.setMatrixAt(i, m4);
      });
      v.cars.mesh.instanceMatrix.needsUpdate = true;
    }
    // Industrien
    for (const [id, m] of this.inds) {
      const ind = this.world.industries.get(id); if (!ind) continue;
      for (const h of m.heaps) {
        const store = h.source === 'in' ? ind.input : ind.output;
        const fill = store.cap(h.good) > 0 ? store.get(h.good) / store.cap(h.good) : 0;
        if ((h.mesh as THREE.Mesh).isMesh) { const s = 0.12 + 0.88 * Math.sqrt(fill); h.mesh.scale.set(s, Math.max(0.05, fill * 1.2), s); }
        else h.mesh.children.forEach((c, i) => (c.visible = i < Math.round(fill * h.mesh.children.length)));
      }
      const u = ind.utilization;
      m.spinners.forEach((s, i) => (s.rotation.z += dt * u * 2.5 * (i % 2 ? 1 : -1) * (simDt > 0 ? 1 : 0)));
      m.nightMats.forEach((nm) => (nm.emissiveIntensity = night * 1.2 * (0.3 + 0.7 * u)));
      if (camPos.distanceTo(m.group.position) < 2500 && simDt > 0) for (const e of m.emitters) {
        const rate = e.kind === 'steam' ? 10 * u * e.scale : e.kind === 'smoke' ? 5 * (0.15 + u) * e.scale : e.kind === 'dust' ? 3 * u : 0;
        if (e.kind === 'glow') { continue; }
        if (Math.random() < rate * dt) {
          const wp = e.pos.clone(); m.group.localToWorld(wp);
          const col = e.kind === 'steam' ? new THREE.Color(0.95, 0.95, 0.95) : e.kind === 'dust' ? new THREE.Color(0.35, 0.33, 0.3) : new THREE.Color(0.45, 0.44, 0.42);
          const spread = e.kind === 'steam' ? 10 : 1;
          wp.x += (Math.random() - 0.5) * spread; wp.z += (Math.random() - 0.5) * spread;
          this.particles.emit(wp, new THREE.Vector3(0, e.kind === 'steam' ? 6 : e.kind === 'dust' ? 1.5 : 4, 0), { life: e.kind === 'steam' ? 9 : 10, size: e.kind === 'steam' ? 14 * e.scale / 2.4 : 4 * e.scale, grow: e.kind === 'steam' ? 5 : 2.5, color: col, alpha: e.kind === 'steam' ? 0.5 : e.kind === 'dust' ? 0.2 : 0.35 });
        }
      }
    }
    // Bahnhöfe: Halden zeigen Lagerbestand
    for (const [id, m] of this.stations) {
      const st = this.world.stations.get(id); if (!st) continue;
      const goods = Object.keys(st.storage.capacity).filter((g) => ['bulk', 'timber'].includes(GOODS[g]?.cls));
      m.heaps.forEach((h, i) => {
        const g = goods[i];
        const mesh = h.mesh as THREE.Mesh;
        if (!g) { mesh.visible = false; return; }
        const fill = st.storage.get(g) / st.storage.cap(g);
        mesh.visible = fill > 0.002;
        const s = 0.25 + 0.75 * Math.sqrt(fill); mesh.scale.set(s, Math.max(0.05, fill * 1.3), s);
        (mesh.material as THREE.MeshStandardMaterial).color.set(GOODS[g].color);
      });
      m.nightMats.forEach((nm) => (nm.emissiveIntensity = night * 1.3));
      m.lamps.emissiveIntensity = night * 5;
    }
    // Förderbänder: bewegte Ware, Geschwindigkeit nach Durchsatz
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (const c of this.conveyors) {
      const st = this.world.stations.get(c.st); if (!st) continue;
      const flow = st.flows[c.ind] ?? 0;
      const ind = this.world.industries.get(c.ind)!;
      const good = flow >= 0 ? Object.keys(ind.type.recipe.outputs).find((x) => GOODS[x].cls !== 'grid') : Object.keys(ind.type.recipe.inputs)[0];
      if (good) c.mat.color.set(GOODS[good].color);
      const active = Math.abs(flow) > 1;
      c.phase += simDt * (active ? Math.sign(flow) * 0.08 : 0);
      const n = c.items.count;
      for (let i = 0; i < n; i++) {
        let f = (i / n + c.phase) % 1; if (f < 0) f += 1;
        const p = c.from.clone().lerp(c.to, f);
        q.setFromEuler(new THREE.Euler(i, i * 2, 0));
        m4.compose(p, q, new THREE.Vector3(1, 1, 1).multiplyScalar(active ? 1 : 0.001));
        c.items.setMatrixAt(i, m4);
      }
      c.items.instanceMatrix.needsUpdate = true;
    }
  }

  pick(obj: THREE.Object3D | null): { industry?: number; station?: number } | null {
    while (obj) { if (obj.userData.industryId != null) return { industry: obj.userData.industryId }; if (obj.userData.stationId != null) return { station: obj.userData.stationId }; obj = obj.parent; }
    return null;
  }
}
