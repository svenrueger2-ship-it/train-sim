import { Vec3 } from '../../core/math';
import { Storage } from './Storage';
import { INDUSTRY_TYPES, IndustryType } from './IndustryTypes';

/**
 * Laufzeitinstanz einer Industrie. Produktion ist kontinuierlich:
 * pro Tick wird der Anteil eines Zyklus berechnet, der durch Inputs, Lagerplatz
 * und Kapazität möglich ist. Fehlen Rohstoffe oder ist das Lager voll, sinkt die Auslastung.
 */
export class Industry {
  input: Storage;
  output: Storage;
  /** Produktionsstufe (Multiplikator auf cyclesPerDay), wächst bei guter Anbindung */
  level = 1;
  utilization = 0;
  /** Monatsstatistik */
  month = { produced: {} as Record<string, number>, consumed: {} as Record<string, number>, shipped: 0, made: 0 };
  lastMonth = { produced: {} as Record<string, number>, consumed: {} as Record<string, number>, shipped: 0, made: 0 };
  /** Grund für Stillstand (für UI) */
  status: 'ok' | 'no_input' | 'output_full' | 'no_power' = 'ok';
  /** Animationsphase für Renderer (läuft nur bei Produktion) */
  activity = 0;

  constructor(public id: number, public typeId: string, public name: string, public pos: Vec3, public angle: number, public owner = 'world') {
    const t = this.type;
    const caps = (rec: Record<string, number>) => Object.fromEntries(Object.entries(rec).map(([g, a]) => [g, a * t.cyclesPerDay * t.storageDays]));
    this.input = new Storage(caps(t.recipe.inputs));
    this.output = new Storage(caps(t.recipe.outputs));
  }
  get type(): IndustryType { return INDUSTRY_TYPES[this.typeId]; }

  /** dtDays: vergangene Spieltage */
  update(dtDays: number) {
    const t = this.type, r = t.recipe;
    const want = t.cyclesPerDay * this.level * dtDays;
    let f = want;
    let status: Industry['status'] = 'ok';
    for (const [g, a] of Object.entries(r.inputs)) { const can = this.input.get(g) / a; if (can < f) { f = can; status = 'no_input'; } }
    for (const [g, a] of Object.entries(r.outputs)) { const can = this.output.free(g) / a; if (can < f) { f = can; status = 'output_full'; } }
    f = Math.max(0, f);
    for (const [g, a] of Object.entries(r.inputs)) { const c = this.input.take(g, a * f); this.month.consumed[g] = (this.month.consumed[g] ?? 0) + c; }
    for (const [g, a] of Object.entries(r.outputs)) { const p = this.output.put(g, a * f); this.month.produced[g] = (this.month.produced[g] ?? 0) + p; this.month.made += p; }
    const u = want > 0 ? f / want : 0;
    // geglättete Auslastung
    const k = Math.min(1, dtDays * 2);
    this.utilization += (u - this.utilization) * k;
    this.status = u > 0.98 ? 'ok' : status;
    this.activity += dtDays * this.utilization * 6;
  }

  /** Monatsabschluss: Produktionsstufe passt sich der Anbindung an (wie in TF/OpenTTD). */
  monthEnd() {
    const isRaw = Object.keys(this.type.recipe.inputs).length === 0;
    if (isRaw && this.month.made > 0) {
      const ratio = this.month.shipped / this.month.made;
      if (ratio > 0.65 && this.level < 4) this.level = Math.min(4, this.level * 1.08);
      else if (ratio < 0.1 && this.level > 0.5) this.level = Math.max(0.5, this.level * 0.97);
    }
    this.lastMonth = this.month;
    this.month = { produced: {}, consumed: {}, shipped: 0, made: 0 };
  }

  accepts(good: string) { return good in this.type.recipe.inputs; }
  produces(good: string) { return good in this.type.recipe.outputs; }

  serialize() {
    return { id: this.id, t: this.typeId, n: this.name, p: this.pos, a: this.angle, o: this.owner, lv: this.level, in: this.input.serialize(), out: this.output.serialize(), u: this.utilization };
  }
  static from(d: any): Industry {
    const i = new Industry(d.id, d.t, d.n, d.p, d.a, d.o);
    i.level = d.lv; i.input = Storage.from(d.in); i.output = Storage.from(d.out); i.utilization = d.u;
    return i;
  }
}
