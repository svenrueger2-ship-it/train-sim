import { Vec3 } from '../../core/math';
import { Storage } from './Storage';

export const STATION_CATCHMENT = 320; // m – Einzugsbereich für Industrien/Städte
export const CONVEYOR_RATE = 600; // t pro Spieltag zwischen Bahnhof und angeschlossener Industrie

export type StationKind = 'freight' | 'passenger';

/**
 * Bahnhof mit eigenem Lager. Angeschlossene Industrien liefern per Förderband
 * in das Bahnhofslager bzw. werden daraus versorgt.
 */
export class Station {
  storage = new Storage();
  industries: number[] = [];
  towns: number[] = [];
  /** aktuelle Förderströme (für Animation): industryId → t/Tag (+ = zum Bahnhof) */
  flows: Record<number, number> = {};
  /** Statistik */
  month = { loaded: 0, unloaded: 0, revenue: 0 };
  lastMonth = { loaded: 0, unloaded: 0, revenue: 0 };
  /** Mindestbestände / Prioritäten pro Ware (Spieler-Einstellung) */
  minStock: Record<string, number> = {};

  constructor(
    public id: number, public name: string, public pos: Vec3, public angle: number,
    public platformSegs: number[], public tracks: number, public platformLength: number,
    public kind: StationKind = 'freight',
  ) {}

  /** Nimmt die Station diese Ware an (Endabnehmer im Einzugsbereich)? */
  acceptsVia(good: string, industries: Map<number, { accepts(g: string): boolean }>) {
    return this.industries.some((id) => industries.get(id)?.accepts(good));
  }

  ensureCapacity(good: string, cap = 2400) { if (!(good in this.storage.capacity)) this.storage.capacity[good] = cap; }

  serialize() {
    return { id: this.id, n: this.name, p: this.pos, a: this.angle, ps: this.platformSegs, tr: this.tracks, pl: this.platformLength, k: this.kind, st: this.storage.serialize(), ms: this.minStock };
  }
  static from(d: any) {
    const s = new Station(d.id, d.n, d.p, d.a, d.ps, d.tr, d.pl, d.k);
    s.storage = Storage.from(d.st); s.minStock = d.ms ?? {};
    return s;
  }
}
