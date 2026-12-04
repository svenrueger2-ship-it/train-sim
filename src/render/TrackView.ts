/**
 * Darstellung des Gleisnetzes: Schotterbett, Schwellen, Schienen, Brücken, Tunnelportale,
 * Oberleitung und Signale. Jedes Segment hat eine eigene Gruppe (Neuaufbau nur bei Änderung).
 */
import * as THREE from 'three';
import { Vec3 } from '../core/math';
import { Interlocking } from '../sim/rail/Interlocking';
import { STRUCT_STEP } from '../sim/rail/TrackBuilder';
import { TrackGraph, TrackSegment } from '../sim/rail/TrackGraph';
import { Terrain } from '../sim/world/Terrain';
import { mat, M } from './models/common';
import { noiseTexture } from './textures';

type Sample = { p: Vec3; t: Vec3 };

/** Extrudiert ein 2D-Profil (seitlich, hoch) entlang einer Raumkurve. */
export function sweep(samples: Sample[], profile: [number, number][], uvScale = 0.25): THREE.BufferGeometry {
  const n = samples.length, m = profile.length;
  const pos = new Float32Array(n * m * 3), uv = new Float32Array(n * m * 2);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const { p, t } = samples[i];
    if (i > 0) acc += Math.hypot(p.x - samples[i - 1].p.x, p.z - samples[i - 1].p.z);
    const l = Math.hypot(t.x, t.z) || 1; const lx = -t.z / l, lz = t.x / l;
    for (let j = 0; j < m; j++) {
      const [a, b] = profile[j]; const k = i * m + j;
      pos[k * 3] = p.x + lx * a; pos[k * 3 + 1] = p.y + b; pos[k * 3 + 2] = p.z + lz * a;
      uv[k * 2] = j / (m - 1); uv[k * 2 + 1] = acc * uvScale;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m - 1; j++) {
    const a = i * m + j, b = a + 1, c = a + m, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const BALLAST: [number, number][] = [[-2.6, -0.85], [-1.7, -0.25], [1.7, -0.25], [2.6, -0.85]];
const RAIL: [number, number][] = [[-0.04, -0.15], [-0.04, -0.02], [-0.035, 0], [0.035, 0], [0.04, -0.02], [0.04, -0.15]];
const DECK: [number, number][] = [[-3.0, -0.3], [-3.0, -1.6], [3.0, -1.6], [3.0, -0.3]];
const PARAPET_L: [number, number][] = [[-3.0, -0.3], [-3.0, 0.8], [-2.8, 0.8], [-2.8, -0.3]];
const PARAPET_R: [number, number][] = [[2.8, -0.3], [2.8, 0.8], [3.0, 0.8], [3.0, -0.3]];

export class TrackView {
  group = new THREE.Group();
  private segGroups = new Map<number, THREE.Group>();
  private mats: Record<string, THREE.Material>;
  private sleeperGeo = new THREE.BoxGeometry(0.25, 0.16, 2.6);
  private signalObjs = new Map<string, { g: THREE.Group; lampR: THREE.MeshStandardMaterial; lampG: THREE.MeshStandardMaterial }>();
  preview: THREE.Group = new THREE.Group();
  highlight: THREE.Mesh | null = null;

  constructor(private graph: TrackGraph, private terrain: Terrain, private lock: Interlocking) {
    const ballastTex = noiseTexture(128, 0.4, 3, 0.55); ballastTex.repeat.set(1, 1);
    this.mats = {
      ballast: new THREE.MeshStandardMaterial({ color: 0x8b847a, map: ballastTex, roughness: 1 }),
      rail: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.3, metalness: 0.9 }),
      sleeper: new THREE.MeshStandardMaterial({ color: 0x7a7670, roughness: 0.9 }),
      deck: M.concrete(), pier: M.concreteDark(), portal: mat(0x8d8577, 0.95, 0),
      mast: mat(0x6e7377, 0.5, 0.7), wire: new THREE.LineBasicMaterial({ color: 0x2a2a2a }),
      previewOk: new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.55, depthWrite: false }),
      previewBad: new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.55, depthWrite: false }),
      hl: new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.5, depthWrite: false }),
    };
    this.group.add(this.preview);
    graph.listeners.push((e) => { if (e.type === 'add') this.addSeg(e.seg); else this.removeSeg(e.seg.id); });
    graph.segments.forEach((s) => this.addSeg(s));
  }

  rebuildAll() { [...this.segGroups.keys()].forEach((k) => this.removeSeg(k)); this.graph.segments.forEach((s) => this.addSeg(s)); this.syncSignals(); }

  private removeSeg(id: number) {
    const g = this.segGroups.get(id); if (!g) return;
    this.group.remove(g); g.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry && m.geometry !== this.sleeperGeo) m.geometry.dispose(); });
    this.segGroups.delete(id);
  }

  private addSeg(seg: TrackSegment) {
    this.removeSeg(seg.id);
    const g = new THREE.Group(); g.userData.segId = seg.id;
    const samples = seg.sample(2);
    const structAt = (s: number) => seg.structures[Math.min(seg.structures.length - 1, Math.round(s / STRUCT_STEP))] ?? 'ground';
    // Abschnitte nach Struktur aufteilen
    const runs: { kind: string; pts: Sample[] }[] = [];
    for (const sm of samples) {
      const k = structAt(sm.s);
      const last = runs[runs.length - 1];
      if (!last || last.kind !== k) { const r = { kind: k, pts: last ? [last.pts[last.pts.length - 1]] : [] as Sample[] }; r.pts.push(sm); runs.push(r); } else last.pts.push(sm);
    }
    for (const r of runs) {
      if (r.pts.length < 2) continue;
      if (r.kind === 'tunnel') continue;
      const ballast = new THREE.Mesh(sweep(r.pts, r.kind === 'bridge' ? [[-2.0, -0.32], [-1.7, -0.25], [1.7, -0.25], [2.0, -0.32]] : BALLAST), this.mats.ballast);
      ballast.receiveShadow = true; g.add(ballast);
      if (r.kind === 'bridge') {
        const deck = new THREE.Mesh(sweep(r.pts, DECK), this.mats.deck); deck.castShadow = deck.receiveShadow = true; g.add(deck);
        for (const pp of [PARAPET_L, PARAPET_R]) { const m = new THREE.Mesh(sweep(r.pts, pp), this.mats.deck); m.castShadow = true; g.add(m); }
        // Pfeiler
        let acc = 0;
        for (let i = 1; i < r.pts.length; i++) {
          acc += Math.hypot(r.pts[i].p.x - r.pts[i - 1].p.x, r.pts[i].p.z - r.pts[i - 1].p.z);
          if (acc < 28) continue; acc = 0;
          const p = r.pts[i].p; const ground = Math.min(this.terrain.heightAt(p.x, p.z), p.y - 2);
          const h = p.y - 1.6 - ground + 2;
          if (h < 1) continue;
          const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, h, 5.2), this.mats.pier);
          pier.position.set(p.x, ground - 2 + h / 2, p.z); pier.rotation.y = -Math.atan2(r.pts[i].t.z, r.pts[i].t.x);
          pier.castShadow = pier.receiveShadow = true; g.add(pier);
        }
      }
    }
    // Schienen (auch im Tunnel unsichtbar → nur außerhalb)
    for (const r of runs) {
      if (r.kind === 'tunnel' || r.pts.length < 2) continue;
      for (const side of [-0.7175, 0.7175]) {
        const prof = RAIL.map(([a, b]) => [a + side, b] as [number, number]);
        const rail = new THREE.Mesh(sweep(r.pts, prof), this.mats.rail); rail.castShadow = true; g.add(rail);
      }
      // Schwellen
      let len = 0; for (let i = 1; i < r.pts.length; i++) len += Math.hypot(r.pts[i].p.x - r.pts[i - 1].p.x, r.pts[i].p.z - r.pts[i - 1].p.z);
      const count = Math.floor(len / 0.65);
      if (count > 0) {
        const inst = new THREE.InstancedMesh(this.sleeperGeo, this.mats.sleeper, count);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
        let k = 0, seg = 0, segPos = 0;
        for (let i = 0; i < count; i++) {
          const target = i * 0.65 + 0.3;
          while (seg < r.pts.length - 2 && segPos + Math.hypot(r.pts[seg + 1].p.x - r.pts[seg].p.x, r.pts[seg + 1].p.z - r.pts[seg].p.z) < target) { segPos += Math.hypot(r.pts[seg + 1].p.x - r.pts[seg].p.x, r.pts[seg + 1].p.z - r.pts[seg].p.z); seg++; }
          const a = r.pts[seg], b = r.pts[seg + 1];
          const sl = Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z) || 1; const f = Math.min(1, (target - segPos) / sl);
          const p = new THREE.Vector3(a.p.x + (b.p.x - a.p.x) * f, a.p.y + (b.p.y - a.p.y) * f - 0.23, a.p.z + (b.p.z - a.p.z) * f);
          q.setFromAxisAngle(up, -Math.atan2(a.t.z, a.t.x));
          m4.compose(p, q, new THREE.Vector3(1, 1, 1)); inst.setMatrixAt(k++, m4);
        }
        inst.count = k; inst.receiveShadow = true; inst.computeBoundingSphere(); g.add(inst);
      }
    }
    // Tunnelportale an Übergängen
    for (let i = 1; i < runs.length; i++) {
      if (runs[i].kind !== 'tunnel' && runs[i - 1].kind !== 'tunnel') continue;
      const sm = runs[i].pts[0];
      const portal = new THREE.Group();
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1.5, 9, 12), this.mats.portal); wall.position.y = 3.6; portal.add(wall);
      const hole = new THREE.Mesh(new THREE.BoxGeometry(1.6, 6.2, 6.2), mat(0x0a0a0a, 1, 0)); hole.position.y = 2.4; portal.add(hole);
      portal.position.set(sm.p.x, sm.p.y - 0.8, sm.p.z); portal.rotation.y = -Math.atan2(sm.t.z, sm.t.x);
      portal.traverse((o) => (o.castShadow = true)); g.add(portal);
    }
    // Oberleitung
    if (seg.spec.electrified) {
      const wirePts: THREE.Vector3[] = [];
      let acc = 60;
      for (let i = 0; i < samples.length; i++) {
        const sm = samples[i];
        if (i > 0) acc += Math.hypot(sm.p.x - samples[i - 1].p.x, sm.p.z - samples[i - 1].p.z);
        wirePts.push(new THREE.Vector3(sm.p.x, sm.p.y + 5.6, sm.p.z));
        if (acc >= 55 && structAt(sm.s) !== 'tunnel') {
          acc = 0;
          const l = Math.hypot(sm.t.x, sm.t.z) || 1; const lx = -sm.t.z / l, lz = sm.t.x / l;
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 6), this.mats.mast);
          mast.position.set(sm.p.x + lx * 3.2, sm.p.y + 3.0, sm.p.z + lz * 3.2); mast.castShadow = true; g.add(mast);
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 3.4), this.mats.mast);
          arm.position.set(sm.p.x + lx * 1.6, sm.p.y + 6.2, sm.p.z + lz * 1.6); arm.rotation.y = -Math.atan2(sm.t.z, sm.t.x); g.add(arm);
        }
      }
      const wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints(wirePts), this.mats.wire); g.add(wire);
    }
    this.group.add(g);
    this.segGroups.set(seg.id, g);
  }

  /** Signale synchronisieren und Signalbegriffe aktualisieren. */
  syncSignals() {
    const keys = new Set(this.lock.signals.keys());
    for (const [k, o] of this.signalObjs) if (!keys.has(k)) { this.group.remove(o.g); this.signalObjs.delete(k); }
    for (const [k, s] of this.lock.signals) {
      if (this.signalObjs.has(k)) continue;
      const n = this.graph.nodes.get(s.node); if (!n) continue;
      const d = { x: n.dir.x * s.side, z: n.dir.z * s.side };
      const right = { x: -d.z, z: d.x };
      const g = new THREE.Group();
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 5.5, 6), mat(0x3a3d40, 0.6, 0.6)); mast.position.y = 2.75; g.add(mast);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.3, 0.35), mat(0x111111, 0.6, 0.3)); head.position.y = 5.3; g.add(head);
      const shield = new THREE.Mesh(new THREE.CircleGeometry(0.75, 20), mat(0x111111, 0.6, 0.3)); shield.position.set(0, 5.3, -0.19); shield.rotation.y = Math.PI; g.add(shield);
      const lampR = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2010, emissiveIntensity: 0 });
      const lampG = new THREE.MeshStandardMaterial({ color: 0x003300, emissive: 0x20ff60, emissiveIntensity: 0 });
      const r = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), lampR); r.position.set(0, 5.6, -0.2); g.add(r);
      const gr = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), lampG); gr.position.set(0, 5.05, -0.2); g.add(gr);
      g.position.set(n.pos.x - d.x * 4 + right.x * 2.8, n.pos.y - 0.5, n.pos.z - d.z * 4 + right.z * 2.8);
      g.rotation.y = Math.atan2(d.x, d.z) ;
      g.traverse((o) => (o.castShadow = true));
      this.group.add(g);
      this.signalObjs.set(k, { g, lampR, lampG });
    }
  }
  updateSignals(headSegOf: (t: number) => number | undefined) {
    for (const [k, o] of this.signalObjs) {
      const s = this.lock.signals.get(k); if (!s) continue;
      const a = this.lock.aspect(s, headSegOf);
      o.lampR.emissiveIntensity = a === 'red' ? 6 : 0; o.lampG.emissiveIntensity = a === 'green' ? 6 : 0;
    }
  }

  /** Vorschau eines geplanten Gleises */
  showPreview(cp: [Vec3, Vec3, Vec3, Vec3] | null, ok: boolean) {
    this.preview.clear();
    if (!cp) return;
    const tmp = new TrackSegment(-1, -1, 1, -1, 1, cp[0], cp[1], cp[2], cp[3], { maxSpeed: 40, electrified: false, kind: 'standard' });
    const m = new THREE.Mesh(sweep(tmp.sample(2), [[-2.2, 0.15], [2.2, 0.15]]), ok ? this.mats.previewOk : this.mats.previewBad);
    m.renderOrder = 10; this.preview.add(m);
  }
  highlightSeg(id: number | null) {
    if (this.highlight) { this.group.remove(this.highlight); this.highlight.geometry.dispose(); this.highlight = null; }
    const s = id != null ? this.graph.segments.get(id) : null; if (!s) return;
    this.highlight = new THREE.Mesh(sweep(s.sample(2), [[-2.4, 0.25], [2.4, 0.25]]), this.mats.hl); this.highlight.renderOrder = 10;
    this.group.add(this.highlight);
  }
}
