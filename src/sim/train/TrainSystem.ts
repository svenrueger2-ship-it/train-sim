/**
 * Zugsteuerung und Zugphysik.
 *  - Längsdynamik: Zugkraft (P/v, begrenzt durch Anfahrzugkraft), Roll-/Luftwiderstand, Steigungskraft, Bremsweg.
 *  - Fahrstraßen: abschnittsweise Reservierung über das Stellwerk (Interlocking).
 *  - Haltestellenbetrieb: Entladen (mit Vergütung) und Beladen aus dem physischen Bahnhofslager.
 */
import { clamp, dist2d, Vec3 } from '../../core/math';
import { GOODS } from '../economy/Goods';
import { Industry } from '../economy/Industry';
import { Station } from '../economy/Station';
import { Finance } from '../economy/Finance';
import { Interlocking } from '../rail/Interlocking';
import { findPath } from '../rail/Pathfinder';
import { DirSeg, TrackGraph } from '../rail/TrackGraph';
import { Train, Vehicle } from './Train';
import { LocoDef, vehicleDef, WagonDef } from './Vehicles';

export const DAY_SECONDS = 12;
const MARGIN = 14; // Haltepunkt vor Ende der Fahrstraße (Grenzzeichen)
const COUPLER = 0.8;
const G = 9.81;
const LOAD_RATE = 14; // t pro Sim-Sekunde und Ladestelle
const PLATFORM_END_GAP = 6;

export interface SimContext {
  graph: TrackGraph;
  lock: Interlocking;
  stations: Map<number, Station>;
  industries: Map<number, Industry>;
  finance: Finance;
  time: () => number;
  message: (text: string, kind?: 'info' | 'good' | 'warn' | 'bad', ref?: { train?: number; station?: number }) => void;
  onDelivery?: (e: { train: number; from: number | null; to: number; good: string; amount: number; revenue: number }) => void;
}

export class TrainSystem {
  constructor(private ctx: SimContext) {}
  private get g() { return this.ctx.graph; }
  private get lock() { return this.ctx.lock; }

  // ---------- Kenngrößen ----------
  length(t: Train) { return t.vehicles.reduce((a, v) => a + vehicleDef(v.def).length, 0) + (t.vehicles.length - 1) * COUPLER; }
  massT(t: Train) { return t.vehicles.reduce((a, v) => a + vehicleDef(v.def).mass + v.cargo.amount, 0); }
  locos(t: Train): LocoDef[] { return t.vehicles.map((v) => vehicleDef(v.def)).filter((d): d is LocoDef => d.kind === 'loco'); }
  maxSpeed(t: Train) { return Math.min(...t.vehicles.map((v) => vehicleDef(v.def).maxSpeed)); }
  brake(t: Train) { const l = this.locos(t); return l.length ? Math.min(...l.map((x) => x.brake)) : 0.4; }
  isElectric(t: Train) { return this.locos(t).some((l) => l.traction === 'electric'); }
  capacity(t: Train) { return t.vehicles.reduce((a, v) => { const d = vehicleDef(v.def); return a + (d.kind === 'wagon' ? d.capacity : 0); }, 0); }
  load(t: Train) { return t.vehicles.reduce((a, v) => a + v.cargo.amount, 0); }

  private segLen(ds: DirSeg) { return this.g.segLen(ds.seg); }

  /** Rückwärts von der Zugspitze um d Meter → Index/Offset im Fahrweg. */
  locate(t: Train, d: number): { idx: number; off: number } {
    let idx = t.cur, off = t.off - d;
    while (off < 0) { if (idx === 0) return { idx: 0, off: 0 }; idx--; off += this.segLen(t.track[idx]); }
    return { idx, off };
  }
  /** Weltposition + Tangente d Meter hinter der Spitze. */
  pointBehind(t: Train, d: number): { p: Vec3; dir: Vec3 } {
    const { idx, off } = this.locate(t, d);
    const ds = t.track[idx];
    return { p: this.g.posOn(ds, off), dir: this.g.tanOn(ds, off) };
  }
  /** Distanz von der Spitze bis (idx, off) voraus. */
  distAhead(t: Train, idx: number, off: number) {
    if (idx === t.cur) return off - t.off;
    let d = this.segLen(t.track[t.cur]) - t.off;
    for (let i = t.cur + 1; i < idx; i++) d += this.segLen(t.track[i]);
    return d + off;
  }

  // ---------- Einsetzen ----------
  /** Setzt einen Zug an einem freien Bahnsteig ein. */
  spawnAtStation(t: Train, stationId: number): boolean {
    const st = this.ctx.stations.get(stationId); if (!st) return false;
    const L = this.length(t);
    for (const segId of st.platformSegs) {
      for (const dir of [1, -1] as const) {
        const head: DirSeg = { seg: segId, dir };
        if (!this.lock.segFree(segId, t.id)) continue;
        // nur an Bahnsteigende (in Fahrtrichtung) anhalten
        const nextSame = this.g.next(head).some((n) => this.g.segments.get(n.seg)?.stationId === stationId);
        if (nextSame) continue;
        const stop = Math.max(1, this.segLen(head) - PLATFORM_END_GAP);
        const behind = this.buildBehind(head, L + 4 - stop, t.id);
        if (!behind) continue;
        t.track = [...behind, head];
        t.cur = t.track.length - 1; t.off = stop; t.resEnd = t.cur; t.goalIdx = t.cur; t.stopOff = stop; t.v = 0;
        this.reserveOccupied(t);
        t.state = 'loading'; t.dwell = 0;
        const oi = t.orders.findIndex((o) => o.station === stationId);
        t.orderIdx = oi >= 0 ? oi : 0;
        if (oi < 0 && t.orders.length) { t.state = 'driving'; t.goalIdx = -1; }
        return true;
      }
    }
    return false;
  }
  /** Rückwärtiges Gleis sammeln, bis `need` Meter erreicht sind. */
  private buildBehind(head: DirSeg, need: number, trainId: number): DirSeg[] | null {
    const out: DirSeg[] = [];
    let cur = head, acc = 0;
    while (acc < need) {
      const prevs = this.g.next({ seg: cur.seg, dir: (-cur.dir) as 1 | -1 }).map((x) => ({ seg: x.seg, dir: (-x.dir) as 1 | -1 }));
      const p = prevs.find((x) => this.lock.segFree(x.seg, trainId) && !out.some((o) => o.seg === x.seg) && x.seg !== head.seg);
      if (!p) return null;
      out.unshift(p); acc += this.segLen(p); cur = p;
    }
    return out;
  }
  private reserveOccupied(t: Train) {
    const tail = this.locate(t, this.length(t));
    for (let i = tail.idx; i <= t.resEnd; i++) {
      this.lock.reserveSeg(t.track[i].seg, t.id);
      if (i > tail.idx) this.lock.reserveNode(this.g.startOf(t.track[i]).node, t.id);
    }
  }

  // ---------- Routenplanung ----------
  private goalTest(stationId: number) {
    return (ds: DirSeg) => {
      const s = this.g.segments.get(ds.seg);
      if (!s || s.stationId !== stationId) return false;
      return !this.g.next(ds).some((n) => this.g.segments.get(n.seg)?.stationId === stationId);
    };
  }
  private pathCost(p: DirSeg[]) { return p.reduce((a, d) => { const s = this.g.segments.get(d.seg)!; return a + s.length / Math.max(5, s.speedLimit); }, 0); }

  /** Plant die Route zum aktuellen Auftrag. avoidBlocked: von anderen Zügen belegte Abschnitte meiden. */
  planRoute(t: Train, avoidBlocked = false): boolean {
    const order = t.orders[t.orderIdx];
    if (!order) { t.state = 'no_orders'; return false; }
    const goal = this.goalTest(order.station);
    const electric = this.isElectric(t);
    const blocked = (id: number) => {
      const s = this.g.segments.get(id)!;
      if (electric && !s.spec.electrified) return true;
      if (avoidBlocked && !this.lock.segFree(id, t.id)) return true;
      return false;
    };
    const penalty = (id: number) => (this.lock.segFree(id, t.id) ? 0 : 90);
    const vmax = this.maxSpeed(t);
    const fwdStart = t.track[t.resEnd];
    const fwd = findPath(this.g, [fwdStart], goal, { blocked, penalty, maxSpeed: vmax });
    let rev: DirSeg[] | null = null;
    let tailInfo: { idx: number; off: number } | null = null;
    if (t.v < 0.2 && t.resEnd === t.cur) {
      tailInfo = this.locate(t, this.length(t));
      const tailDs = t.track[tailInfo.idx];
      rev = findPath(this.g, [{ seg: tailDs.seg, dir: (-tailDs.dir) as 1 | -1 }], goal, { blocked, penalty, maxSpeed: vmax });
    }
    const cf = fwd ? this.pathCost(fwd) : Infinity;
    const cr = rev ? this.pathCost(rev) + 45 : Infinity;
    if (!isFinite(cf) && !isFinite(cr)) { t.state = 'no_path'; return false; }
    if (cr < cf) {
      this.reverse(t);
      t.track = t.track.slice(0, t.cur + 1).concat(rev!.slice(1));
    } else {
      t.track = t.track.slice(0, t.resEnd + 1).concat(fwd!.slice(1));
    }
    t.goalIdx = t.track.length - 1;
    const gl = this.segLen(t.track[t.goalIdx]);
    t.stopOff = Math.max(1, gl - PLATFORM_END_GAP);
    if (t.goalIdx === t.cur) t.stopOff = Math.max(t.stopOff, t.off);
    t.state = 'driving';
    return true;
  }

  /** Fahrtrichtungswechsel: die bisherige Zugschlusposition wird neue Spitze. */
  reverse(t: Train) {
    // vorausreservierte Abschnitte freigeben
    for (let i = t.cur + 1; i <= t.resEnd; i++) { this.lock.releaseSeg(t.track[i].seg, t.id); this.lock.releaseNode(this.g.startOf(t.track[i]).node, t.id); }
    const tail = this.locate(t, this.length(t));
    const nt: DirSeg[] = [];
    for (let i = t.cur; i >= tail.idx; i--) nt.push({ seg: t.track[i].seg, dir: (-t.track[i].dir) as 1 | -1 });
    t.track = nt;
    t.cur = nt.length - 1;
    t.off = this.segLen(nt[t.cur]) - tail.off;
    t.resEnd = t.cur; t.goalIdx = -1;
    t.reversed = !t.reversed;
  }

  /** Fordert den nächsten Blockabschnitt an (bis zum nächsten Signal oder Ziel). */
  private extend(t: Train): boolean {
    if (t.resEnd >= t.goalIdx) return true;
    const segs: number[] = [], nodes: number[] = [];
    let i = t.resEnd + 1;
    for (;;) {
      const ds = t.track[i];
      if (!this.g.segments.has(ds.seg)) return false;
      nodes.push(this.g.startOf(ds).node);
      segs.push(ds.seg);
      if (i >= t.goalIdx) break;
      const e = this.g.endOf(ds);
      if (this.lock.signalAt(e.node, (-e.side) as 1 | -1)) break;
      i++;
    }
    if (!segs.every((s) => this.lock.segFree(s, t.id)) || !nodes.every((n) => this.lock.nodeFree(n, t.id))) return false;
    segs.forEach((s) => this.lock.reserveSeg(s, t.id));
    nodes.forEach((n) => this.lock.reserveNode(n, t.id));
    t.resEnd = i;
    return true;
  }

  /** Abschnitte hinter dem Zugschluss freigeben und Fahrweg kürzen. */
  private releaseBehind(t: Train) {
    const tail = this.locate(t, this.length(t) + 2);
    if (tail.idx <= 0) return;
    const keep = new Set(t.track.slice(tail.idx, t.resEnd + 1).map((d) => d.seg));
    for (let i = 0; i < tail.idx; i++) {
      if (!keep.has(t.track[i].seg)) this.lock.releaseSeg(t.track[i].seg, t.id);
      this.lock.releaseNode(this.g.startOf(t.track[i + 1]).node, t.id);
    }
    t.track = t.track.slice(tail.idx);
    t.cur -= tail.idx; t.resEnd -= tail.idx; t.goalIdx -= tail.idx;
  }

  /** Prüft, ob der geplante (nicht reservierte) Weg noch existiert – z. B. nach Abriss. */
  private validate(t: Train) {
    for (let i = t.resEnd + 1; i < t.track.length; i++) if (!this.g.segments.has(t.track[i].seg)) { t.track = t.track.slice(0, t.resEnd + 1); t.goalIdx = -1; return; }
  }

  // ---------- Simulation ----------
  update(t: Train, dt: number) {
    if (!t.track.length) return;
    t.rerouteCooldown -= dt;
    if (t.state === 'loading') { this.station(t, dt); this.physics(t, dt, 0); return; }
    if (t.halted) { t.state = 'stopped'; this.physics(t, dt, 0); return; }
    if (!t.orders.length) { t.state = 'no_orders'; this.physics(t, dt, 0); return; }
    this.validate(t);
    if (t.goalIdx < 0) {
      if (t.rerouteCooldown > 0) { this.physics(t, dt, 0); return; }
      if (!this.planRoute(t)) { t.rerouteCooldown = 4; this.physics(t, dt, Math.max(0, this.distAhead(t, t.resEnd, this.segLen(t.track[t.resEnd])) - MARGIN)); return; }
    }
    const b = this.brake(t);
    // Blockabschnitte anfordern, sobald der Bremsweg das Fahrstraßenende erreicht
    const brakeDist = (t.v * t.v) / (2 * b) + 150;
    let dEnd = this.authorized(t);
    if (t.resEnd < t.goalIdx && dEnd < brakeDist) {
      if (!this.extend(t) && t.rerouteCooldown <= 0) {
        // Stauumfahrung: alternative Route um belegte Abschnitte suchen
        t.rerouteCooldown = 3;
        const saved = { track: t.track.slice(), goal: t.goalIdx, stop: t.stopOff };
        t.track = t.track.slice(0, t.resEnd + 1);
        if (!(this.planRoute(t, true) && this.extend(t))) { t.track = saved.track; t.goalIdx = saved.goal; t.stopOff = saved.stop; t.state = 'driving'; }
      }
      dEnd = this.authorized(t);
    }
    this.physics(t, dt, dEnd);
    this.releaseBehind(t);
    // Zustände
    if (t.resEnd >= t.goalIdx && t.cur === t.goalIdx && Math.abs(t.off - t.stopOff) < 0.6 && t.v < 0.3) {
      t.v = 0; t.state = 'loading'; t.dwell = 0; t.waitTime = 0; t.activity = 'idle';
      const st = this.ctx.stations.get(t.orders[t.orderIdx].station);
      if (st) this.ctx.message(`${t.name} ist in ${st.name} angekommen.`, 'info', { train: t.id, station: st.id });
    } else if (t.v < 0.05 && dEnd < 2 && t.resEnd < t.goalIdx) {
      t.state = 'waiting_signal'; t.waitTime += dt;
    } else { t.state = 'driving'; t.waitTime = 0; }
  }

  /** Erlaubte Fahrdistanz bis Halt (Fahrstraßenende oder Haltepunkt). */
  private authorized(t: Train) {
    if (t.goalIdx >= 0 && t.resEnd >= t.goalIdx) return this.distAhead(t, t.goalIdx, t.stopOff);
    return this.distAhead(t, t.resEnd, this.segLen(t.track[t.resEnd])) - MARGIN;
  }

  /** Längsdynamik. dAuth: verbleibende erlaubte Fahrdistanz. */
  private physics(t: Train, dt: number, dAuth: number) {
    const b = this.brake(t);
    const m = this.massT(t) * 1000;
    const L = this.length(t);
    // Zielgeschwindigkeit
    let target = this.maxSpeed(t);
    const tail = this.locate(t, L);
    for (let i = tail.idx; i <= t.cur; i++) target = Math.min(target, this.g.segments.get(t.track[i].seg)?.speedLimit ?? 5);
    let d = this.segLen(t.track[t.cur]) - t.off;
    for (let i = t.cur + 1; i < t.track.length && d < 3000; i++) {
      const lim = this.g.segments.get(t.track[i].seg)?.speedLimit ?? 5;
      target = Math.min(target, Math.sqrt(lim * lim + 2 * b * 0.85 * d));
      d += this.segLen(t.track[i]);
    }
    target = Math.min(target, Math.sqrt(2 * b * 0.85 * Math.max(0, dAuth)));
    if (dAuth < 0.3) target = 0;
    // Kräfte
    const locos = this.locos(t);
    const seg = this.g.segments.get(t.track[t.cur].seg);
    const electrified = seg?.spec.electrified ?? false;
    let P = 0, TE = 0;
    for (const l of locos) { if (l.traction === 'electric' && !electrified) continue; P += l.power * 1000; TE += l.tractiveEffort * 1000; }
    const grade = (this.g.tanOn(t.track[t.cur], t.off).y + this.g.tanOn(t.track[tail.idx], tail.off).y) / 2;
    const nW = t.vehicles.length;
    const resist = m * G * 0.0018 + 0.5 * 1.2 * (7 + 1.2 * nW) * t.v * t.v + m * G * grade;
    let a: number;
    if (t.v < target - 0.15) {
      const throttle = clamp((target - t.v) / 1.5, 0.15, 1);
      const F = Math.min(TE, P / Math.max(t.v, 0.8)) * throttle;
      a = (F - resist) / m;
      t.throttle = throttle;
    } else if (t.v > target + 0.02) {
      a = Math.max(-b * 1.25, (target - t.v) / Math.max(dt, 0.016));
      t.throttle = -Math.min(1, -a / b);
    } else { a = Math.max(-b, -resist / m); a = 0; t.throttle = 0.1; }
    t.v = Math.max(0, t.v + a * dt);
    let step = t.v * dt;
    if (step > Math.max(0, dAuth)) { step = Math.max(0, dAuth); if (dAuth < 0.05) t.v = 0; }
    this.advance(t, step);
    t.odometer += step;
    // Energiekosten
    if (t.throttle > 0 && step > 0) {
      for (const l of locos) t.costAcc += l.energyPerKm * (step / 1000) * t.throttle * (0.4 + 0.6 * this.load(t) / Math.max(1, this.capacity(t)));
      if (t.costAcc > 250) { this.ctx.finance.book('operating', -t.costAcc, { train: t.id }); t.costAcc = 0; }
    }
    t.smoke = Math.max(0, t.throttle) * (0.3 + 0.7 * clamp(t.v / 10, 0, 1));
  }

  private advance(t: Train, d: number) {
    t.off += d;
    while (t.off > this.segLen(t.track[t.cur]) && t.cur < t.track.length - 1) { t.off -= this.segLen(t.track[t.cur]); t.cur++; }
    t.off = Math.min(t.off, this.segLen(t.track[t.cur]));
  }

  // ---------- Bahnhofsbetrieb ----------
  private station(t: Train, dt: number) {
    const order = t.orders[t.orderIdx];
    const st = order && this.ctx.stations.get(order.station);
    if (!order || !st) { this.depart(t); return; }
    t.dwell += dt;
    let budget = LOAD_RATE * dt;
    t.activity = 'idle';
    // 1) Entladen
    if (order.unload) {
      for (const v of t.vehicles) {
        if (budget <= 0) break;
        if (!v.cargo.good || v.cargo.amount <= 0.001 || v.cargo.origin === st.id) continue;
        const good = v.cargo.good;
        st.ensureCapacity(good);
        const amt = Math.min(budget, v.cargo.amount, st.storage.free(good));
        if (amt <= 0) continue;
        st.storage.put(good, amt);
        v.cargo.amount -= amt; budget -= amt;
        t.activity = 'unloading';
        if (st.acceptsVia(good, this.ctx.industries)) this.pay(t, v, st, good, amt);
        if (v.cargo.amount <= 0.001) { v.cargo = { good: null, amount: 0, origin: null, loadedAt: 0 }; }
      }
      if (t.activity === 'unloading') return;
    }
    // 2) Beladen
    if (order.load !== 'none') {
      for (const v of t.vehicles) {
        if (budget <= 0) break;
        const def = vehicleDef(v.def); if (def.kind !== 'wagon') continue;
        const free = def.capacity - v.cargo.amount; if (free <= 0.001) continue;
        const cands = v.cargo.good ? [v.cargo.good] : order.good ? [order.good] : Object.keys(st.storage.amounts);
        const good = cands.find((gd) => GOODS[gd]?.cls === def.cls && st.storage.get(gd) - (st.minStock[gd] ?? 0) > 0.01 && (!order.good || gd === order.good));
        if (!good) continue;
        const amt = Math.min(budget, free, st.storage.get(good) - (st.minStock[good] ?? 0));
        if (amt <= 0) continue;
        st.storage.take(good, amt);
        if (!v.cargo.good) v.cargo = { good, amount: 0, origin: st.id, loadedAt: this.ctx.time() };
        v.cargo.amount += amt; budget -= amt;
        st.month.loaded += amt;
        t.activity = 'loading';
      }
      if (t.activity === 'loading') return;
      if (order.load === 'full' && this.couldStillLoad(t, st, order.good)) return; // auf Volllast warten
    }
    if (t.dwell >= Math.max(3, order.wait)) this.depart(t);
  }

  /** Gibt es Wagen, die an dieser Station prinzipiell noch beladen werden könnten? */
  private couldStillLoad(t: Train, st: Station, only?: string): boolean {
    const producible = new Set<string>();
    for (const id of st.industries) { const ind = this.ctx.industries.get(id); if (ind) Object.keys(ind.type.recipe.outputs).forEach((g) => producible.add(g)); }
    Object.keys(st.storage.amounts).forEach((g) => producible.add(g));
    return t.vehicles.some((v) => {
      const d = vehicleDef(v.def); if (d.kind !== 'wagon' || v.cargo.amount >= (d as WagonDef).capacity - 0.01) return false;
      if (v.cargo.good) return true;
      return [...producible].some((g) => GOODS[g]?.cls === d.cls && (!only || g === only));
    });
  }

  private pay(t: Train, v: Vehicle, st: Station, good: string, amt: number) {
    const gd = GOODS[good];
    const from = v.cargo.origin != null ? this.ctx.stations.get(v.cargo.origin) : undefined;
    const km = from ? dist2d(from.pos, st.pos) / 1000 : 0;
    const days = (this.ctx.time() - v.cargo.loadedAt) / DAY_SECONDS;
    const timeFactor = days < 20 ? 1 : Math.max(0.35, 1 - (days - 20) * 0.015);
    const rev = amt * (gd.baseRate + gd.perKm * km) * timeFactor;
    this.ctx.finance.book('transport', rev, { train: t.id, good, station: st.id, t: this.ctx.time() });
    t.stats.revenue += rev; t.stats.tons += amt;
    st.month.unloaded += amt; st.month.revenue += rev;
    this.ctx.onDelivery?.({ train: t.id, from: v.cargo.origin, to: st.id, good, amount: amt, revenue: rev });
  }

  private depart(t: Train) {
    t.stats.trips++;
    t.activity = 'idle';
    t.orderIdx = t.orders.length ? (t.orderIdx + 1) % t.orders.length : 0;
    t.goalIdx = -1; t.state = 'driving';
  }

  remove(t: Train) { this.lock.releaseAll(t.id); }
}
