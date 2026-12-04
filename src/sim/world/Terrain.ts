/**
 * Höhenfeld der Spielwelt. Reines Datenmodell (kein Rendering).
 * Welt-x/z ∈ [-size/2, size/2], y = Höhe in Metern, Wasserspiegel = WATER_LEVEL.
 */
import { SimplexNoise } from '../../core/noise';
import { clamp, smoothstep, Vec3 } from '../../core/math';

export const WATER_LEVEL = 0;

export interface DirtyRect { x0: number; z0: number; x1: number; z1: number }

export class Terrain {
  readonly size: number;
  readonly res: number; // Vertices pro Seite
  readonly cell: number;
  readonly h: Float32Array;
  /** Feuchte/Vegetation 0..1 (für Wälder, Felder) */
  readonly moisture: Float32Array;
  /** Ursprungshöhen – für Speicherstände nur Differenzen sichern */
  private base: Float32Array;
  private listeners: ((r: DirtyRect) => void)[] = [];

  constructor(readonly seed: number, size = 2560, res = 513) {
    this.size = size; this.res = res; this.cell = size / (res - 1);
    this.h = new Float32Array(res * res);
    this.moisture = new Float32Array(res * res);
    this.generate();
    this.base = this.h.slice();
  }

  onChange(fn: (r: DirtyRect) => void) { this.listeners.push(fn); }

  private generate() {
    const n = new SimplexNoise(this.seed);
    const n2 = new SimplexNoise(this.seed + 17);
    const { res, size } = this;
    const half = size / 2;
    // Fluss: mäandernde Linie von Nord nach Süd im Osten der Karte
    const riverX = (z: number) => 860 + n2.fbm(z * 0.0012, 3.3, 3) * 200;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const x = -half + i * this.cell, z = -half + j * this.cell;
        // Grundhügel
        let h = 18 + n.fbm(x * 0.0011, z * 0.0011, 5) * 22;
        // Gebirge im Norden (z < 0) – Klimazone "alpin"
        const mountainMask = smoothstep(-150, -900, z) * (0.6 + 0.4 * n2.fbm(x * 0.0007, 7.1, 2));
        h += mountainMask * Math.pow(n.ridged(x * 0.0016 + 10, z * 0.0016, 5), 2.2) * 260;
        // Flache Ebene in der Mitte (Startgebiet)
        const centerFlat = smoothstep(700, 250, Math.hypot(x + 50, z - 120));
        h = h * (1 - centerFlat * 0.75) + 14 * centerFlat * 0.75;
        // Flusstal
        const dx = Math.abs(x - riverX(z));
        const valley = smoothstep(140, 20, dx);
        h = h * (1 - valley) + (-6) * valley;
        // See im Südwesten
        const lake = smoothstep(260, 90, Math.hypot(x + 760, z - 720) + n2.noise2(x * 0.01, z * 0.01) * 35);
        h = h * (1 - lake) + (-9) * lake;
        // Kartenrand sanft absenken (Küste im Süden)
        const coast = smoothstep(half - 260, half - 20, z);
        h = h * (1 - coast) + (-14) * coast;
        this.h[j * res + i] = h;
        this.moisture[j * res + i] = clamp(0.5 + n2.fbm(x * 0.002 + 50, z * 0.002, 4) * 0.9, 0, 1);
      }
    }
  }

  idx(i: number, j: number) { return j * this.res + i; }
  toGrid(x: number): number { return (x + this.size / 2) / this.cell; }
  toWorld(i: number): number { return -this.size / 2 + i * this.cell; }
  inBounds(x: number, z: number, margin = 0) { const h = this.size / 2 - margin; return x > -h && x < h && z > -h && z < h; }

  heightAt(x: number, z: number): number {
    const gx = clamp(this.toGrid(x), 0, this.res - 1.001), gz = clamp(this.toGrid(z), 0, this.res - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const r = this.res, h = this.h;
    const a = h[j * r + i], b = h[j * r + i + 1], c = h[(j + 1) * r + i], d = h[(j + 1) * r + i + 1];
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
  }
  moistureAt(x: number, z: number): number {
    const i = clamp(Math.round(this.toGrid(x)), 0, this.res - 1), j = clamp(Math.round(this.toGrid(z)), 0, this.res - 1);
    return this.moisture[j * this.res + i];
  }
  slopeAt(x: number, z: number): number {
    const e = this.cell;
    const dx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const dz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    return Math.hypot(dx, dz);
  }
  isWater(x: number, z: number) { return this.heightAt(x, z) < WATER_LEVEL + 0.3; }

  /**
   * Planiert das Gelände entlang einer Polyline (Gleistrasse) auf die Trassenhöhe.
   * width = Planum-Breite, falloff = Böschungsbreite. Punkte mit skip=true (Brücke/Tunnel) werden ausgelassen.
   * Liefert das bewegte Erdvolumen (m³) für die Baukosten.
   */
  gradeAlong(points: { p: Vec3; skip?: boolean }[], width: number, falloff: number, apply = true): number {
    const target = new Map<number, { h: number; w: number }>();
    const R = width / 2 + falloff;
    for (let k = 0; k < points.length - 1; k++) {
      const a = points[k], b = points[k + 1];
      if (a.skip || b.skip) continue;
      const minX = Math.min(a.p.x, b.p.x) - R, maxX = Math.max(a.p.x, b.p.x) + R;
      const minZ = Math.min(a.p.z, b.p.z) - R, maxZ = Math.max(a.p.z, b.p.z) + R;
      const i0 = Math.max(0, Math.floor(this.toGrid(minX))), i1 = Math.min(this.res - 1, Math.ceil(this.toGrid(maxX)));
      const j0 = Math.max(0, Math.floor(this.toGrid(minZ))), j1 = Math.min(this.res - 1, Math.ceil(this.toGrid(maxZ)));
      const sx = b.p.x - a.p.x, sz = b.p.z - a.p.z, sl2 = sx * sx + sz * sz || 1;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = this.toWorld(i), z = this.toWorld(j);
        let t = ((x - a.p.x) * sx + (z - a.p.z) * sz) / sl2; t = clamp(t, 0, 1);
        const px = a.p.x + sx * t, pz = a.p.z + sz * t;
        const d = Math.hypot(x - px, z - pz);
        if (d > R) continue;
        const w = d <= width / 2 ? 1 : smoothstep(R, width / 2, d);
        const th = a.p.y + (b.p.y - a.p.y) * t - 0.6; // Schotterbett sitzt auf dem Planum
        const idx = this.idx(i, j);
        const cur = target.get(idx);
        if (!cur || w > cur.w) target.set(idx, { h: th, w });
      }
    }
    let volume = 0;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    target.forEach(({ h, w }, idx) => {
      const old = this.h[idx];
      const nh = old + (h - old) * w;
      volume += Math.abs(nh - old) * this.cell * this.cell;
      if (apply) {
        this.h[idx] = nh;
        const i = idx % this.res, j = Math.floor(idx / this.res);
        x0 = Math.min(x0, i); x1 = Math.max(x1, i); z0 = Math.min(z0, j); z1 = Math.max(z1, j);
      }
    });
    if (apply && x0 <= x1) this.emit({ x0, z0, x1, z1 });
    return volume;
  }

  /** Planiert ein gedrehtes Rechteck (Gebäudefläche). */
  flattenRect(c: Vec3, angle: number, length: number, width: number, height: number, falloff = 12): number {
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const R = Math.hypot(length, width) / 2 + falloff;
    const i0 = Math.max(0, Math.floor(this.toGrid(c.x - R))), i1 = Math.min(this.res - 1, Math.ceil(this.toGrid(c.x + R)));
    const j0 = Math.max(0, Math.floor(this.toGrid(c.z - R))), j1 = Math.min(this.res - 1, Math.ceil(this.toGrid(c.z + R)));
    let volume = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = this.toWorld(i) - c.x, dz = this.toWorld(j) - c.z;
      const u = Math.abs(dx * ca + dz * sa) - length / 2, v = Math.abs(-dx * sa + dz * ca) - width / 2;
      const d = Math.hypot(Math.max(u, 0), Math.max(v, 0));
      if (d > falloff) continue;
      const w = d <= 0 ? 1 : smoothstep(falloff, 0, d);
      const idx = this.idx(i, j), old = this.h[idx];
      const nh = old + (height - old) * w;
      volume += Math.abs(nh - old) * this.cell * this.cell;
      this.h[idx] = nh;
    }
    this.emit({ x0: i0, z0: j0, x1: i1, z1: j1 });
    return volume;
  }

  private emit(r: DirtyRect) { this.listeners.forEach((f) => f(r)); }

  /** Speicherstand: nur geänderte Höhen sichern. */
  serializeDiff(): [number, number][] {
    const out: [number, number][] = [];
    for (let k = 0; k < this.h.length; k++) if (Math.abs(this.h[k] - this.base[k]) > 1e-3) out.push([k, Math.round(this.h[k] * 100) / 100]);
    return out;
  }
  applyDiff(diff: [number, number][]) {
    for (const [k, v] of diff) this.h[k] = v;
    this.emit({ x0: 0, z0: 0, x1: this.res - 1, z1: this.res - 1 });
  }
}
