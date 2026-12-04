/**
 * Wälder als instanzierte Bäume in Kacheln (Frustum-Culling je Kachel).
 * Bäume werden beim Bau von Gleisen/Gebäuden entfernt.
 */
import * as THREE from 'three';
import { gfx } from '../platform/Platform';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../core/math';
import { SimplexNoise } from '../core/noise';
import { Terrain, WATER_LEVEL } from '../sim/world/Terrain';

const CHUNK = 320;

function colorGeo(g0: THREE.BufferGeometry, c: THREE.Color) {
  const g = g0.index ? g0.toNonIndexed() : g0;
  g.deleteAttribute('uv');
  const n = g.attributes.position.count; const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}

interface Tree { x: number; z: number; s: number; r: number; kind: 0 | 1; alive: boolean }
interface Chunk { trees: Tree[]; meshes: THREE.InstancedMesh[]; idx: number[][] }

export class Vegetation {
  group = new THREE.Group();
  private chunks = new Map<string, Chunk>();
  private geos: THREE.BufferGeometry[];
  private mats: THREE.MeshStandardMaterial[];
  private season = -1;

  constructor(private t: Terrain, private isBlocked: (x: number, z: number) => boolean) {
    const trunk = new THREE.CylinderGeometry(0.25, 0.4, 3, 5).translate(0, 1.5, 0);
    const c1 = new THREE.ConeGeometry(2.6, 6.5, 7).translate(0, 5.2, 0);
    const c2 = new THREE.ConeGeometry(2.0, 5.0, 7).translate(0, 8.0, 0);
    const c3 = new THREE.ConeGeometry(1.3, 3.6, 7).translate(0, 10.5, 0);
    const conifer = mergeGeometries([colorGeo(trunk.clone(), new THREE.Color(0.3, 0.2, 0.12)), colorGeo(c1, new THREE.Color(1, 1, 1)), colorGeo(c2, new THREE.Color(0.95, 0.95, 0.95)), colorGeo(c3, new THREE.Color(0.9, 0.9, 0.9))])!;
    const crown = new THREE.IcosahedronGeometry(3.2, 1).scale(1, 0.9, 1).translate(0, 6.5, 0);
    const crown2 = new THREE.IcosahedronGeometry(2.3, 1).translate(1.4, 8.2, 0.6);
    const decid = mergeGeometries([colorGeo(trunk.clone().scale(1, 1.6, 1), new THREE.Color(0.3, 0.22, 0.14)), colorGeo(crown, new THREE.Color(1, 1, 1)), colorGeo(crown2, new THREE.Color(0.92, 0.92, 0.92))])!;
    // Leichte Unregelmäßigkeit der Kronen
    for (const g of [conifer, decid]) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 3.2) { p.setX(i, p.getX(i) * (0.9 + Math.sin(i * 12.9) * 0.12)); p.setZ(i, p.getZ(i) * (0.9 + Math.cos(i * 7.3) * 0.12)); } g.computeVertexNormals(); }
    this.geos = [conifer, decid];
    this.mats = [
      new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x2a4a26, roughness: 0.9, flatShading: true }),
      new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x3d6a2a, roughness: 0.9, flatShading: true }),
    ];
    this.generate();
  }

  private generate() {
    const t = this.t, rng = new Rng(t.seed + 99), n = new SimplexNoise(t.seed + 42);
    const half = t.size / 2;
    for (let z = -half + 20; z < half - 20; z += gfx.treeSpacing) for (let x = -half + 20; x < half - 20; x += gfx.treeSpacing) {
      const px = x + rng.range(-3.5, 3.5), pz = z + rng.range(-3.5, 3.5);
      const forest = n.fbm(px * 0.0035, pz * 0.0035, 3) + t.moistureAt(px, pz) * 0.5 - 0.42;
      const h = t.heightAt(px, pz);
      if (forest < 0 || rng.next() > Math.min(0.9, forest * 2.5)) continue;
      if (h < WATER_LEVEL + 1.2 || h > 185 || t.slopeAt(px, pz) > 0.8 || this.isBlocked(px, pz)) continue;
      const kind: 0 | 1 = h > 60 || n.noise2(px * 0.004, pz * 0.004) > 0.1 ? 0 : 1;
      this.chunkAt(px, pz).trees.push({ x: px, z: pz, s: rng.range(0.75, 1.35), r: rng.range(0, Math.PI * 2), kind, alive: true });
    }
    // Einzelbäume / Baumreihen in offener Landschaft
    for (let i = 0; i < 2500; i++) {
      const px = rng.range(-half + 30, half - 30), pz = rng.range(-half + 30, half - 30); const h = t.heightAt(px, pz);
      if (h < WATER_LEVEL + 1.5 || h > 150 || this.isBlocked(px, pz)) continue;
      this.chunkAt(px, pz).trees.push({ x: px, z: pz, s: rng.range(0.8, 1.3), r: rng.range(0, 6.28), kind: 1, alive: true });
    }
    this.chunks.forEach((c) => this.buildChunk(c));
  }
  private chunkAt(x: number, z: number): Chunk {
    const k = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let c = this.chunks.get(k); if (!c) { c = { trees: [], meshes: [], idx: [[], []] }; this.chunks.set(k, c); }
    return c;
  }
  private buildChunk(c: Chunk) {
    c.meshes.forEach((m) => { this.group.remove(m); m.dispose(); });
    c.meshes = []; c.idx = [[], []];
    for (const kind of [0, 1] as const) {
      const list = c.trees.filter((tr) => tr.kind === kind && tr.alive);
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(this.geos[kind], this.mats[kind], list.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      const col = new THREE.Color();
      list.forEach((tr, i) => {
        p.set(tr.x, this.t.heightAt(tr.x, tr.z) - 0.3, tr.z);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), tr.r); s.setScalar(tr.s);
        m.compose(p, q, s); im.setMatrixAt(i, m);
        const v = 0.85 + ((tr.r * 1000) % 1) * 0.3;
        im.setColorAt(i, col.setRGB(v, v, v));
      });
      im.castShadow = true; im.receiveShadow = true;
      im.computeBoundingSphere();
      this.group.add(im); c.meshes.push(im);
    }
  }

  /** Entfernt Bäume entlang einer Polyline bzw. in einem Radius. */
  clearAlong(points: { x: number; z: number }[], radius: number) {
    const touched = new Set<Chunk>();
    for (const p of points) {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const c = this.chunks.get(`${Math.floor(p.x / CHUNK) + dx},${Math.floor(p.z / CHUNK) + dz}`); if (!c) continue;
        for (const tr of c.trees) if (tr.alive && Math.hypot(tr.x - p.x, tr.z - p.z) < radius) { tr.alive = false; touched.add(c); }
      }
    }
    touched.forEach((c) => this.buildChunk(c));
  }
  /** Höhe nach Planierung neu setzen */
  refresh() { this.chunks.forEach((c) => this.buildChunk(c)); }

  setSeason(season: number) {
    if (season === this.season) return;
    this.season = season;
    const conif = [0x2c4a2a, 0x2a4a26, 0x2a4a26, 0x294425][season];
    const decid = [0x6b5a45, 0x5c8a35, 0x3d6a2a, 0xb0682a][season];
    this.mats[0].color.setHex(conif); this.mats[1].color.setHex(decid);
  }
}
