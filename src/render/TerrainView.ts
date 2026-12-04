/**
 * Geländedarstellung: Höhenfeld-Mesh mit Vertexfarben (Klimazonen, Felder, Fels, Schnee, Strand),
 * Detailtextur, Wasserflächen mit Reflexion. Teilaktualisierung bei Planierung.
 */
import * as THREE from 'three';
import { SimplexNoise } from '../core/noise';
import { Terrain, WATER_LEVEL } from '../sim/world/Terrain';
import { noiseTexture, waterNormalTexture } from './textures';

export class TerrainView {
  mesh: THREE.Mesh;
  water: THREE.Mesh;
  private geo: THREE.BufferGeometry;
  private n: SimplexNoise;
  private season = -1;
  private waterNormal: THREE.Texture;
  /** Bereiche mit Feldern (Stadtumland) */
  fieldCenters: { x: number; z: number; r: number }[] = [];

  constructor(private t: Terrain, scene: THREE.Scene) {
    this.n = new SimplexNoise(t.seed + 5);
    const { res } = t;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(res * res * 3), col = new Float32Array(res * res * 3), uv = new Float32Array(res * res * 2);
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const k = j * res + i;
      pos[k * 3] = t.toWorld(i); pos[k * 3 + 1] = t.h[k]; pos[k * 3 + 2] = t.toWorld(j);
      uv[k * 2] = i / 6; uv[k * 2 + 1] = j / 6;
    }
    const idx = new Uint32Array((res - 1) * (res - 1) * 6); let p = 0;
    for (let j = 0; j < res - 1; j++) for (let i = 0; i < res - 1; i++) {
      const a = j * res + i, b = a + 1, c = a + res, d = c + 1;
      idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    this.geo = geo;
    const detail = noiseTexture(512, 0.08, 11, 0.32);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.96, metalness: 0 });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.name = 'terrain';
    scene.add(this.mesh);

    this.waterNormal = waterNormalTexture();
    this.waterNormal.repeat.set(60, 60);
    const wmat = new THREE.MeshPhysicalMaterial({ color: 0x1d4a5e, roughness: 0.06, metalness: 0.1, normalMap: this.waterNormal, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.88, envMapIntensity: 1.2 });
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(t.size * 2.2, t.size * 2.2), wmat);
    this.water.rotation.x = -Math.PI / 2; this.water.position.y = WATER_LEVEL; this.water.receiveShadow = true;
    scene.add(this.water);

    t.onChange((r) => this.updateRegion(r.x0 - 1, r.z0 - 1, r.x1 + 1, r.z1 + 1));
  }

  setSeason(season: number) {
    if (season === this.season) return;
    this.season = season;
    this.recolor(0, 0, this.t.res - 1, this.t.res - 1);
  }

  private color(x: number, z: number, h: number, slope: number, m: number, out: THREE.Color) {
    const n = this.n;
    const s = this.season; // 0 Winter 1 Frühling 2 Sommer 3 Herbst
    const det = n.noise2(x * 0.02, z * 0.02) * 0.5 + n.noise2(x * 0.11, z * 0.11) * 0.25;
    const south = THREE.MathUtils.smoothstep(z, 0, 1200); // wärmere Klimazone im Süden
    // Gras
    const lush = new THREE.Color(0.2, 0.36, 0.12), dry = new THREE.Color(0.47, 0.45, 0.24);
    const springC = new THREE.Color(0.26, 0.44, 0.14), autumnC = new THREE.Color(0.45, 0.38, 0.17);
    out.copy(lush).lerp(dry, THREE.MathUtils.clamp(1 - m + south * 0.35 + det * 0.3, 0, 1) * 0.8);
    if (s === 1) out.lerp(springC, 0.4); if (s === 3) out.lerp(autumnC, 0.45);
    // Felder (Flickenteppich in flachem Gelände)
    const fx = Math.floor((x + 3000) / 70), fz = Math.floor((z + 3000) / 48);
    const hsh = Math.abs(Math.sin(fx * 127.1 + fz * 311.7) * 43758.5453) % 1;
    const fieldZone = n.noise2(x * 0.0018 + 20, z * 0.0018) > 0.22 && slope < 0.09 && h > 2 && h < 45;
    if (fieldZone && hsh < 0.62) {
      const palette = s === 2 ? [[0.78, 0.66, 0.3], [0.42, 0.52, 0.18], [0.55, 0.42, 0.25], [0.7, 0.6, 0.25]]
        : s === 3 ? [[0.5, 0.38, 0.22], [0.42, 0.33, 0.2], [0.55, 0.45, 0.25], [0.35, 0.4, 0.18]]
        : s === 1 ? [[0.35, 0.5, 0.16], [0.45, 0.36, 0.24], [0.3, 0.46, 0.14], [0.5, 0.55, 0.2]]
        : [[0.45, 0.38, 0.28], [0.4, 0.34, 0.25], [0.42, 0.42, 0.3], [0.38, 0.33, 0.24]];
      const c = palette[Math.floor(hsh * 5.33) % 4];
      const stripe = 0.94 + 0.06 * Math.sin((x * 0.7 + z * 0.3));
      out.setRGB(c[0] * stripe, c[1] * stripe, c[2] * stripe);
    }
    // Strand / Ufer
    if (h < WATER_LEVEL + 1.6) out.lerp(new THREE.Color(0.62, 0.56, 0.4), THREE.MathUtils.smoothstep(h, WATER_LEVEL + 1.6, WATER_LEVEL + 0.2));
    if (h < WATER_LEVEL - 0.5) out.setRGB(0.32, 0.3, 0.22);
    // Fels
    const rock = THREE.MathUtils.smoothstep(slope, 0.45, 0.85);
    out.lerp(new THREE.Color(0.38 + det * 0.1, 0.36 + det * 0.1, 0.34 + det * 0.08), rock);
    // Schnee: Gebirge ganzjährig, im Winter überall
    const snowLine = (s === 0 ? -50 : s === 3 ? 150 : 175) + n.noise2(x * 0.01, z * 0.01) * 25;
    let snow = THREE.MathUtils.smoothstep(h, snowLine, snowLine + 25) * (1 - rock * 0.6);
    if (s === 0) snow = Math.max(snow, (0.75 - south * 0.4) * (1 - rock * 0.5) * (h > WATER_LEVEL + 0.5 ? 1 : 0));
    out.lerp(new THREE.Color(0.93, 0.95, 0.98), THREE.MathUtils.clamp(snow, 0, 1));
  }

  private recolor(i0: number, j0: number, i1: number, j1: number) {
    const t = this.t, col = this.geo.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let j = Math.max(0, j0); j <= Math.min(t.res - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(t.res - 1, i1); i++) {
      const x = t.toWorld(i), z = t.toWorld(j), k = j * t.res + i;
      this.color(x, z, t.h[k], t.slopeAt(x, z), t.moisture[k], c);
      col.setXYZ(k, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  private updateRegion(i0: number, j0: number, i1: number, j1: number) {
    const t = this.t, pos = this.geo.attributes.position as THREE.BufferAttribute;
    for (let j = Math.max(0, j0); j <= Math.min(t.res - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(t.res - 1, i1); i++) pos.setY(j * t.res + i, t.h[j * t.res + i]);
    pos.needsUpdate = true;
    this.geo.computeVertexNormals();
    if (this.season >= 0) this.recolor(i0, j0, i1, j1);
  }

  update(time: number) { this.waterNormal.offset.set(time * 0.004, time * 0.0025); }
}
