import { DirSeg } from '../rail/TrackGraph';

export interface Cargo { good: string | null; amount: number; origin: number | null; loadedAt: number }
export interface Vehicle { def: string; cargo: Cargo; built: number; wear: number }

export type LoadMode = 'none' | 'full' | 'any';
export interface Order {
  station: number;
  unload: boolean;
  load: LoadMode;
  /** nur diese Ware laden (optional) */
  good?: string;
  /** Mindesthaltezeit in s */
  wait: number;
}

export type TrainState = 'driving' | 'waiting_signal' | 'loading' | 'no_path' | 'stopped' | 'no_orders';

/** Laufzeitdaten eines Zuges (reine Daten – Logik im TrainSystem). */
export class Train {
  /** Fahrweg: track[cur] = Segment mit der Zugspitze; Indizes < cur liegen hinter der Spitze */
  track: DirSeg[] = [];
  cur = 0;
  off = 0;
  /** letzter reservierter Index in track */
  resEnd = 0;
  /** Zielsegment-Index und Halteposition */
  goalIdx = -1;
  stopOff = 0;
  v = 0;
  /** Fahrtrichtung relativ zur Wagenreihung (true = Lok hinten, schiebend) */
  reversed = false;
  state: TrainState = 'no_orders';
  orders: Order[] = [];
  orderIdx = 0;
  dwell = 0;
  throttle = 0; // -1..1 (Anzeige/Effekte)
  /** Rauch/Effekte */
  smoke = 0;
  rerouteCooldown = 0;
  waitTime = 0;
  odometer = 0;
  costAcc = 0;
  /** Ereignis beim Haltestellenbetrieb */
  activity: 'idle' | 'loading' | 'unloading' = 'idle';
  stats = { revenue: 0, trips: 0, tons: 0 };
  /** manuell angehalten */
  halted = false;

  constructor(public id: number, public name: string, public vehicles: Vehicle[]) {}

  serialize() {
    return {
      id: this.id, n: this.name, v: this.vehicles, tr: this.track, c: this.cur, o: this.off, re: this.resEnd, g: this.goalIdx, so: this.stopOff,
      sp: this.v, r: this.reversed, s: this.state, ord: this.orders, oi: this.orderIdx, d: this.dwell, st: this.stats, h: this.halted, od: this.odometer,
    };
  }
  static from(d: any): Train {
    const t = new Train(d.id, d.n, d.v);
    Object.assign(t, { track: d.tr, cur: d.c, off: d.o, resEnd: d.re, goalIdx: d.g, stopOff: d.so, v: d.sp, reversed: d.r, state: d.s, orders: d.ord, orderIdx: d.oi, dwell: d.d, stats: d.st, halted: d.h, odometer: d.od ?? 0 });
    return t;
  }
}
