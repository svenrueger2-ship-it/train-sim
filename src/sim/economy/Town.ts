import { Rng, Vec3 } from '../../core/math';

export interface Building { x: number; z: number; w: number; d: number; h: number; rot: number; kind: 'house' | 'block' | 'shop' | 'tower'; hue: number }

/**
 * Stadt: wächst, wenn sie versorgt ist (Strom, später Waren), schrumpft bei Mangel.
 */
export class Town {
  buildings: Building[] = [];
  powerSupply = 0; // 0..1 Versorgungsgrad
  growth = 0; // Einwohner/Monat (Anzeige)
  demand: Record<string, number> = {};
  private acc = 0;
  version = 0;

  constructor(public id: number, public name: string, public center: Vec3, public population: number, public seed: number) {
    this.layout();
  }

  /** Strombedarf in MWh pro Spieltag */
  get powerDemand() { return this.population * 0.0016; }

  /** Gebäude deterministisch aus Seed + Einwohnerzahl erzeugen (Straßenraster mit Zufallsvariation). */
  layout() {
    const rng = new Rng(this.seed);
    const count = Math.round(this.population / 38);
    const out: Building[] = [];
    const block = 34;
    let ring = 0, placed = 0;
    while (placed < count && ring < 40) {
      for (let gx = -ring; gx <= ring && placed < count; gx++) for (let gz = -ring; gz <= ring && placed < count; gz++) {
        if (Math.max(Math.abs(gx), Math.abs(gz)) !== ring) continue;
        const centerness = 1 - Math.min(1, ring / 9);
        for (let k = 0; k < 2 && placed < count; k++) {
          const r = rng.next();
          const kind: Building['kind'] = centerness > 0.75 && r < 0.35 ? 'tower' : centerness > 0.45 && r < 0.5 ? 'block' : r < 0.12 ? 'shop' : 'house';
          const w = kind === 'tower' ? 16 : kind === 'block' ? 20 : 9 + rng.next() * 4;
          const d = kind === 'tower' ? 16 : kind === 'block' ? 12 : 8 + rng.next() * 3;
          const h = kind === 'tower' ? 30 + rng.next() * 40 : kind === 'block' ? 12 + rng.next() * 9 : kind === 'shop' ? 6 : 6 + rng.next() * 3;
          const ox = (k === 0 ? -8 : 8) + (rng.next() - 0.5) * 3;
          out.push({ x: this.center.x + gx * block + ox, z: this.center.z + gz * block + (rng.next() - 0.5) * 4, w, d, h, rot: 0, kind, hue: rng.next() });
          placed++;
        }
      }
      ring++;
    }
    this.buildings = out;
    this.version++;
  }

  /** Monatsabschluss: Wachstum abhängig vom Versorgungsgrad. */
  monthEnd() {
    const target = this.powerSupply > 0.9 ? 0.018 : this.powerSupply > 0.5 ? 0.006 : this.powerSupply > 0.1 ? -0.002 : -0.008;
    const delta = Math.round(this.population * target);
    this.growth = delta;
    this.population = Math.max(200, this.population + delta);
    this.acc += Math.abs(delta);
    if (this.acc > 30) { this.acc = 0; this.layout(); }
  }

  serialize() { return { id: this.id, n: this.name, c: this.center, p: this.population, s: this.seed }; }
  static from(d: any) { return new Town(d.id, d.n, d.c, d.p, d.s); }
}
