/**
 * Spielwelt / Simulationskern. Hält alle Teilsysteme und führt den festen Simulationsschritt aus.
 * Keine Abhängigkeit zu Rendering oder DOM → headless testbar, später servertauglich (Multiplayer).
 */
import { EventBus } from '../core/EventBus';
import { dist2d, Vec3 } from '../core/math';
import { Finance } from './economy/Finance';
import { GOODS } from './economy/Goods';
import { Industry } from './economy/Industry';
import { INDUSTRY_TYPES } from './economy/IndustryTypes';
import { CONVEYOR_RATE, Station, STATION_CATCHMENT } from './economy/Station';
import { Town } from './economy/Town';
import { Interlocking } from './rail/Interlocking';
import { Anchor, commitTrack, planTrack, straightSegmentStructures, TrackPlan } from './rail/TrackBuilder';
import { Side, TRACK_SPECS, TrackGraph, TrackSpec } from './rail/TrackGraph';
import { Order, Train, Vehicle } from './train/Train';
import { DAY_SECONDS, TrainSystem } from './train/TrainSystem';
import { LOCOS, vehicleDef, WAGONS } from './train/Vehicles';
import { Terrain } from './world/Terrain';

export type GameMode = 'career' | 'sandbox' | 'endless' | 'realism';
export interface Message { id: number; t: number; date: string; text: string; kind: 'info' | 'good' | 'warn' | 'bad'; ref?: { train?: number; station?: number } }
export interface Delivery { t: number; train: number; from: number | null; to: number; good: string; amount: number; revenue: number }

export type WorldEvents = {
  message: Message;
  delivery: Delivery;
  stationAdded: Station; stationRemoved: Station;
  industryAdded: Industry;
  trainAdded: Train; trainRemoved: Train;
  monthEnd: { key: string };
  signalsChanged: void;
};

/** Pufferbestand je Ware im Bahnhofssilo (Abholung aus der Industrie) */
export const STATION_BUFFER = 500;
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export const START_YEAR = 1962;
export const SIM_STEP = 1 / 30;

export class World {
  readonly bus = new EventBus<WorldEvents>();
  terrain: Terrain;
  graph = new TrackGraph();
  lock: Interlocking;
  stations = new Map<number, Station>();
  industries = new Map<number, Industry>();
  towns = new Map<number, Town>();
  trains = new Map<number, Train>();
  finance: Finance;
  trainSys: TrainSystem;
  messages: Message[] = [];
  deliveries: Delivery[] = [];
  time = 0; // Sim-Sekunden
  totalDelivered = 0;
  private lastMonth = 0;
  private nextId = 1;
  private msgId = 1;
  /** Stromnetz-Statistik */
  grid = { produced: 0, consumed: 0, monthProduced: 0, lastMonthProduced: 0, demand: 0 };

  constructor(public seed: number, public mode: GameMode = 'career') {
    this.terrain = new Terrain(seed);
    this.lock = new Interlocking(this.graph);
    // Spielbeginn im Frühjahr (1. April)
    this.time = 90 * DAY_SECONDS; this.lastMonth = 3;
    const start = mode === 'sandbox' ? 1e9 : mode === 'realism' ? 2_500_000 : 6_000_000;
    this.finance = new Finance(start, this.monthKey(3));
    this.finance.unlimited = mode === 'sandbox';
    this.trainSys = new TrainSystem({
      graph: this.graph, lock: this.lock, stations: this.stations, industries: this.industries, finance: this.finance,
      time: () => this.time,
      message: (text, kind, ref) => this.message(text, kind, ref),
      onDelivery: (e) => {
        // Teilmengen einer Entladung zu einer Lieferung zusammenfassen
        const last = this.deliveries[this.deliveries.length - 1];
        if (last && last.train === e.train && last.to === e.to && last.good === e.good && this.time - last.t < 3) { last.amount += e.amount; last.revenue += e.revenue; last.t = this.time; this.totalDelivered += e.amount; return; }
        const d = { ...e, t: this.time }; this.deliveries.push(d); this.totalDelivered += e.amount;
        if (this.deliveries.length > 400) this.deliveries.shift();
        this.bus.emit('delivery', d);
      },
    });
  }

  id() { return this.nextId++; }
  get day() { return Math.floor(this.time / DAY_SECONDS); }
  get costFactor() { return this.mode === 'realism' ? 1.5 : 1; }
  monthKey(m: number) { return `${START_YEAR + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`; }
  dateString(t = this.time) {
    const d = Math.floor(t / DAY_SECONDS); const m = Math.floor(d / 30);
    return `${(d % 30) + 1}. ${MONTHS[m % 12]} ${START_YEAR + Math.floor(m / 12)}`;
  }
  /** Jahreszeit 0..1 (0 = 1. Januar) */
  get yearPhase() { return (this.time / DAY_SECONDS / 360) % 1; }

  message(text: string, kind: Message['kind'] = 'info', ref?: Message['ref']) {
    const m: Message = { id: this.msgId++, t: this.time, date: this.dateString(), text, kind, ref };
    this.messages.push(m); if (this.messages.length > 200) this.messages.shift();
    this.bus.emit('message', m);
  }

  // ======================= Simulationsschritt =======================
  step(dt = SIM_STEP) {
    this.time += dt;
    const dtDays = dt / DAY_SECONDS;
    for (const ind of this.industries.values()) ind.update(dtDays);
    for (const st of this.stations.values()) this.stationTransfer(st, dtDays);
    for (const t of this.trains.values()) this.trainSys.update(t, dt);
    this.updateGrid(dtDays);
    const month = Math.floor(this.day / 30);
    if (month !== this.lastMonth) { this.lastMonth = month; this.monthEnd(month); }
  }

  /** Förderbänder zwischen Industrie und Bahnhofslager. */
  private stationTransfer(st: Station, dtDays: number) {
    const cap = CONVEYOR_RATE * dtDays;
    for (const id of st.industries) {
      const ind = this.industries.get(id); if (!ind) continue;
      let flow = 0;
      for (const g of Object.keys(ind.type.recipe.outputs)) {
        if (GOODS[g].cls === 'grid') continue;
        st.ensureCapacity(g);
        // Bahnhofssilo hält nur einen Puffer vor – der Rest bleibt sichtbar auf dem Werksgelände
        const buffer = Math.max(0, STATION_BUFFER - st.storage.get(g));
        const n = ind.output.take(g, Math.min(cap, st.storage.free(g), buffer));
        st.storage.put(g, n); ind.month.shipped += n; flow += n;
      }
      for (const g of Object.keys(ind.type.recipe.inputs)) {
        const n = st.storage.take(g, Math.min(cap, ind.input.free(g)));
        ind.input.put(g, n); flow -= n;
      }
      st.flows[id] = flow / dtDays;
    }
  }

  /** Stromnetz: Kraftwerke speisen ein, Städte im Umkreis verbrauchen. */
  private updateGrid(dtDays: number) {
    let supply = 0;
    for (const ind of this.industries.values()) supply += ind.output.take('electricity', Infinity);
    this.grid.produced += supply; this.grid.monthProduced += supply;
    let demand = 0;
    for (const t of this.towns.values()) demand += t.powerDemand * dtDays;
    this.grid.demand = demand / Math.max(dtDays, 1e-9);
    const ratio = demand > 0 ? Math.min(1, supply / demand) : 0;
    this.grid.consumed += Math.min(supply, demand);
    for (const t of this.towns.values()) t.powerSupply += (ratio - t.powerSupply) * Math.min(1, dtDays * 0.8);
  }

  private monthEnd(month: number) {
    const f = this.finance;
    // Fahrzeugwartung
    for (const t of this.trains.values()) {
      const m = t.vehicles.reduce((a, v) => a + vehicleDef(v.def).maintenance, 0) / 12 * this.costFactor;
      f.book('maintenance', -m, { train: t.id });
      t.vehicles.forEach((v) => (v.wear = Math.min(1, v.wear + 0.004)));
    }
    let km = 0; this.graph.segments.forEach((s) => (km += s.length / 1000));
    f.book('track_maintenance', -km * 900 * this.costFactor);
    for (const i of this.industries.values()) i.monthEnd();
    for (const t of this.towns.values()) t.monthEnd();
    this.grid.lastMonthProduced = this.grid.monthProduced; this.grid.monthProduced = 0;
    for (const s of this.stations.values()) { s.lastMonth = s.month; s.month = { loaded: 0, unloaded: 0, revenue: 0 }; }
    f.monthEnd(this.monthKey(month));
    this.bus.emit('monthEnd', { key: this.monthKey(month - 1) });
    if (f.money < 0 && this.mode !== 'sandbox') this.message('Kontostand negativ! Nimm einen Kredit auf oder senke Kosten.', 'bad');
  }

  // ======================= Bauen =======================
  private pay(cost: number, cat: 'construction' | 'vehicles' = 'construction'): boolean {
    cost *= this.costFactor;
    if (!this.finance.canAfford(cost)) { this.message(`Nicht genug Geld (benötigt ${fmtMoney(cost)}).`, 'warn'); return false; }
    this.finance.book(cat, -cost); return true;
  }

  planTrack(start: Anchor, end: Anchor, spec: TrackSpec, opts?: { heightOffset?: number; startDir?: Vec3 }) { return planTrack(this.graph, this.terrain, start, end, spec, opts); }
  buildTrack(plan: TrackPlan, spec: TrackSpec) {
    if (!plan.valid) return null;
    if (plan.start.kind === 'segment' && this.lock.segOwner.has(plan.start.seg)) { this.message('Gleis ist durch einen Zug belegt.', 'warn'); return null; }
    if (plan.end.kind === 'segment' && this.lock.segOwner.has(plan.end.seg)) { this.message('Gleis ist durch einen Zug belegt.', 'warn'); return null; }
    if (!this.pay(plan.cost)) return null;
    return commitTrack(this.graph, this.terrain, plan, spec);
  }

  /** Bahnhof mit 1–4 Bahnsteiggleisen. angle: Richtung der Gleisachse. */
  buildStation(center: Vec3, angle: number, tracks: number, length: number, name?: string, free = false): Station | null {
    const dir = { x: Math.cos(angle), y: 0, z: Math.sin(angle) }, lat = { x: -dir.z, y: 0, z: dir.x };
    if (this.collidesOBB(stationOBB(center, angle, tracks, length))) { this.message('Hier ist kein Platz für einen Bahnhof.', 'warn'); return null; }
    const h = this.terrain.heightAt(center.x, center.z);
    if (h < 1) { this.message('Bahnhöfe können nicht im Wasser gebaut werden.', 'warn'); return null; }
    const cost = 120_000 + tracks * length * 900;
    if (!free && !this.pay(cost)) return null;
    const width = tracks * 5 + 22;
    this.terrain.flattenRect({ x: center.x + lat.x * 6, y: 0, z: center.z + lat.z * 6 }, angle, length + 30, width + 8, h, 18);
    const y = h + 0.55;
    const segs: number[] = [];
    const id = this.id();
    for (let k = 0; k < tracks; k++) {
      const o = (k - (tracks - 1) / 2) * 5;
      const a = this.graph.addNode({ x: center.x - dir.x * length / 2 + lat.x * o, y, z: center.z - dir.z * length / 2 + lat.z * o }, dir);
      const b = this.graph.addNode({ x: center.x + dir.x * length / 2 + lat.x * o, y, z: center.z + dir.z * length / 2 + lat.z * o }, dir);
      const s = this.graph.connect(a.id, 1, b.id, -1, TRACK_SPECS.electric);
      s.stationId = id; s.structures = straightSegmentStructures(s, this.terrain);
      segs.push(s.id);
    }
    const st = new Station(id, name ?? this.autoName(center, 'Bf'), { x: center.x, y: h, z: center.z }, angle, segs, tracks, length);
    this.stations.set(id, st);
    this.relink();
    this.bus.emit('stationAdded', st);
    return st;
  }

  buildIndustry(typeId: string, pos: Vec3, angle: number, owner = 'world', free = false): Industry | null {
    const t = INDUSTRY_TYPES[typeId]; if (!t) return null;
    if (this.collidesOBB({ c: pos, a: angle, l: t.footprint.l, w: t.footprint.w })) { this.message('Hier ist kein Platz.', 'warn'); return null; }
    if (this.terrain.heightAt(pos.x, pos.z) < 1) { this.message('Nicht im Wasser bauen.', 'warn'); return null; }
    if (!free && !this.pay(t.buildCost)) return null;
    const h = this.terrain.heightAt(pos.x, pos.z);
    this.terrain.flattenRect(pos, angle, t.footprint.l, t.footprint.w, h, 20);
    const ind = new Industry(this.id(), typeId, this.autoName(pos, t.name), { x: pos.x, y: h, z: pos.z }, angle, owner);
    this.industries.set(ind.id, ind);
    this.relink();
    this.bus.emit('industryAdded', ind);
    return ind;
  }

  addTown(name: string, center: Vec3, population: number) {
    const t = new Town(this.id(), name, { ...center, y: this.terrain.heightAt(center.x, center.z) }, population, this.seed + this.nextId * 7);
    this.towns.set(t.id, t); return t;
  }

  /** Belegte Grundflächen als gedrehte Rechtecke (für Kollisionsprüfung). */
  footprints(): OBB[] {
    const out: OBB[] = [];
    for (const i of this.industries.values()) out.push({ c: i.pos, a: i.angle, l: i.type.footprint.l, w: i.type.footprint.w });
    for (const s of this.stations.values()) out.push(stationOBB(s.pos, s.angle, s.tracks, s.platformLength));
    return out;
  }
  collidesOBB(o: OBB) { return this.footprints().some((f) => obbOverlap(f, o)); }

  /** Einzugsbereiche neu berechnen. */
  relink() {
    for (const st of this.stations.values()) {
      st.industries = [...this.industries.values()].filter((i) => dist2d(i.pos, st.pos) < STATION_CATCHMENT).map((i) => i.id);
      st.towns = [...this.towns.values()].filter((t) => dist2d(t.center, st.pos) < STATION_CATCHMENT + 200).map((t) => t.id);
      for (const id of st.industries) { const ind = this.industries.get(id)!; for (const g of [...Object.keys(ind.type.recipe.inputs), ...Object.keys(ind.type.recipe.outputs)]) if (GOODS[g].cls !== 'grid') st.ensureCapacity(g); }
    }
  }

  autoName(p: Vec3, suffix: string) {
    let best: Town | null = null, bd = Infinity;
    for (const t of this.towns.values()) { const d = dist2d(t.center, p); if (d < bd) { bd = d; best = t; } }
    const base = best ? best.name : 'Neuland';
    let name = `${base} ${suffix}`, k = 2;
    const used = new Set([...this.stations.values()].map((s) => s.name).concat([...this.industries.values()].map((i) => i.name)));
    while (used.has(name)) name = `${base} ${suffix} ${k++}`;
    return name;
  }

  buyTrain(locoId: string, wagons: string[], stationId: number, orders: Order[], name?: string): Train | null {
    const defs = [locoId, ...wagons];
    const cost = defs.reduce((a, d) => a + vehicleDef(d).price, 0);
    const vehicles: Vehicle[] = defs.map((d) => ({ def: d, cargo: { good: null, amount: 0, origin: null, loadedAt: 0 }, built: this.time, wear: 0 }));
    const t = new Train(this.id(), name ?? `Zug ${String(this.trains.size + 1).padStart(3, '0')}`, vehicles);
    t.orders = orders;
    if (!this.trainSys.spawnAtStation(t, stationId)) { this.message('Kein freier Bahnsteig für den neuen Zug.', 'warn'); return null; }
    if (!this.pay(cost, 'vehicles')) { this.lock.releaseAll(t.id); return null; }
    this.trains.set(t.id, t);
    this.bus.emit('trainAdded', t);
    this.message(`${t.name} in Dienst gestellt (${LOCOS[locoId]?.name ?? locoId}).`, 'good', { train: t.id });
    return t;
  }

  sellTrain(id: number) {
    const t = this.trains.get(id); if (!t) return;
    const value = t.vehicles.reduce((a, v) => a + vehicleDef(v.def).price * 0.55 * (1 - v.wear), 0);
    this.trainSys.remove(t); this.trains.delete(id);
    this.finance.book('vehicle_sales', value);
    this.bus.emit('trainRemoved', t);
  }

  toggleSignal(node: number, side: Side) {
    const on = this.lock.toggleSignal(node, side);
    if (on && !this.pay(18_000)) { this.lock.toggleSignal(node, side); return false; }
    this.bus.emit('signalsChanged', undefined);
    return on;
  }

  /** Gleis abreißen (nicht wenn von Zug belegt). */
  removeSegment(id: number): boolean {
    if (this.lock.segOwner.has(id)) { this.message('Gleis ist belegt und kann nicht abgerissen werden.', 'warn'); return false; }
    const seg = this.graph.segments.get(id); if (!seg) return false;
    this.graph.removeSegment(id);
    for (const s of [...this.lock.signals.values()]) if (!this.graph.nodes.has(s.node)) this.lock.signals.delete(`${s.node}:${s.side}`);
    if (seg.stationId != null) {
      const st = this.stations.get(seg.stationId);
      if (st) { st.platformSegs = st.platformSegs.filter((x) => this.graph.segments.has(x)); if (!st.platformSegs.length) { this.stations.delete(st.id); this.bus.emit('stationRemoved', st); } }
    }
    this.finance.book('construction', seg.length * 30);
    this.bus.emit('signalsChanged', undefined);
    return true;
  }

  // ======================= Speichern / Laden =======================
  serialize() {
    return {
      v: 1, seed: this.seed, mode: this.mode, time: this.time, nextId: this.nextId, lastMonth: this.lastMonth,
      terrain: this.terrain.serializeDiff(), graph: this.graph.serialize(),
      structures: [...this.graph.segments.values()].map((s) => [s.id, s.structures.map((x) => x[0]).join('')]),
      signals: this.lock.serialize(),
      stations: [...this.stations.values()].map((s) => s.serialize()),
      industries: [...this.industries.values()].map((i) => i.serialize()),
      towns: [...this.towns.values()].map((t) => t.serialize()),
      trains: [...this.trains.values()].map((t) => t.serialize()),
      finance: this.finance.serialize(), grid: this.grid, messages: this.messages.slice(-40),
    };
  }
  static load(d: ReturnType<World['serialize']>): World {
    const w = new World(d.seed, d.mode);
    w.time = d.time; w.nextId = d.nextId; w.lastMonth = d.lastMonth;
    w.terrain.applyDiff(d.terrain);
    w.graph.load(d.graph);
    const map: Record<string, 'ground' | 'bridge' | 'tunnel'> = { g: 'ground', b: 'bridge', t: 'tunnel' };
    for (const [id, str] of d.structures as [number, string][]) { const s = w.graph.segments.get(id); if (s) s.structures = [...str].map((c) => map[c]); }
    w.lock.load(d.signals);
    for (const t of d.towns) { const town = Town.from(t); w.towns.set(town.id, town); }
    for (const s of d.stations) { const st = Station.from(s); w.stations.set(st.id, st); }
    for (const i of d.industries) { const ind = Industry.from(i); w.industries.set(ind.id, ind); }
    w.relink();
    for (const t of d.trains) {
      const tr = Train.from(t); w.trains.set(tr.id, tr);
      // Reservierungen wiederherstellen
      const tail = w.trainSys.locate(tr, w.trainSys.length(tr));
      for (let i = tail.idx; i <= tr.resEnd; i++) { w.lock.reserveSeg(tr.track[i].seg, tr.id); if (i > tail.idx) w.lock.reserveNode(w.graph.startOf(tr.track[i]).node, tr.id); }
    }
    w.finance.load(d.finance); w.grid = d.grid; w.messages = d.messages;
    return w;
  }
}

export interface OBB { c: Vec3; a: number; l: number; w: number }
/** Stationsfläche: Gleise + Empfangsgebäude auf der +lat-Seite */
export function stationOBB(c: Vec3, a: number, tracks: number, length: number): OBB {
  const lat = { x: -Math.sin(a), z: Math.cos(a) };
  const w = tracks * 5 + 20;
  return { c: { x: c.x + lat.x * 7, y: c.y, z: c.z + lat.z * 7 }, a, l: length + 10, w };
}
export function obbOverlap(A: OBB, B: OBB): boolean {
  const axes = [A.a, A.a + Math.PI / 2, B.a, B.a + Math.PI / 2];
  const corners = (o: OBB) => { const ca = Math.cos(o.a), sa = Math.sin(o.a); return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => ({ x: o.c.x + ca * u * o.l / 2 - sa * v * o.w / 2, z: o.c.z + sa * u * o.l / 2 + ca * v * o.w / 2 })); };
  const ca = corners(A), cb = corners(B);
  for (const ax of axes) {
    const dx = Math.cos(ax), dz = Math.sin(ax);
    const pa = ca.map((p) => p.x * dx + p.z * dz), pb = cb.map((p) => p.x * dx + p.z * dz);
    if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
  }
  return true;
}

export function fmtMoney(v: number) {
  const a = Math.abs(v);
  const s = a >= 1e6 ? (a / 1e6).toFixed(2).replace('.', ',') + ' Mio. €' : Math.round(a).toLocaleString('de-DE') + ' €';
  return (v < 0 ? '−' : '') + s;
}
export { LOCOS, WAGONS };
