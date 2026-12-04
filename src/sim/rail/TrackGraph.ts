/**
 * Gleisnetz als Graph.
 *
 * Modell: Ein TrackNode ist ein Punkt mit Tangente t. Jeder Knoten hat zwei Seiten:
 *   Seite +1 → Gleise, die in Richtung +t abgehen; Seite -1 → Gleise in Richtung -t.
 * Ein Zug, der über Seite s in einen Knoten einfährt, verlässt ihn über Seite -s.
 * Hängen an einer Seite mehrere Segmente, ist der Knoten eine Weiche.
 *
 * Ein TrackSegment ist eine kubische Bézierkurve zwischen zwei Knoten mit
 * Bogenlängen-Tabelle für exaktes Abtasten nach Distanz.
 */
import { bezier, bezierDeriv, clamp, dist, flatDir, lerp, lerpV, norm, scale, sub, add, Vec3, len2d } from '../../core/math';

export type Side = 1 | -1;

export interface TrackNode {
  id: number;
  pos: Vec3;
  dir: Vec3; // horizontale Einheitstangente
  /** Segment-IDs an Seite +1 bzw. -1 */
  plus: number[];
  minus: number[];
}

export type Structure = 'ground' | 'bridge' | 'tunnel';

export interface TrackSpec {
  /** Höchstgeschwindigkeit der Gleisklasse (m/s) */
  maxSpeed: number;
  electrified: boolean;
  kind: 'standard' | 'highspeed';
}

export class TrackSegment {
  length = 0;
  private lut: number[] = []; // kumulative Länge je Stützstelle
  private static N = 48;
  /** minimaler Kurvenradius (m) */
  minRadius = Infinity;
  /** maximale Steigung (Promille) */
  maxGrade = 0;
  /** Geschwindigkeitslimit aus Radius + Gleisklasse (m/s) */
  speedLimit = 0;
  /** Struktur pro Abschnitt: Stützstellen-Strukturen (Brücke/Tunnel) */
  structures: Structure[] = [];
  stationId: number | null = null;

  constructor(
    public id: number,
    public a: number, public sa: Side,
    public b: number, public sb: Side,
    public p0: Vec3, public p1: Vec3, public p2: Vec3, public p3: Vec3,
    public spec: TrackSpec,
  ) { this.rebuild(); }

  rebuild() {
    const N = TrackSegment.N;
    this.lut = [0];
    let prev = this.p0, L = 0;
    for (let i = 1; i <= N; i++) { const p = bezier(this.p0, this.p1, this.p2, this.p3, i / N); L += dist(prev, p); this.lut.push(L); prev = p; }
    this.length = L;
    // Krümmung und Steigung
    let minR = Infinity, maxG = 0;
    const step = Math.max(2, L / 40);
    for (let s = 0; s + step <= L; s += step) {
      const d0 = this.tangentAt(s), d1 = this.tangentAt(s + step);
      const ang = Math.acos(clamp(d0.x * d1.x + d0.z * d1.z, -1, 1));
      if (ang > 1e-5) minR = Math.min(minR, step / ang);
      maxG = Math.max(maxG, Math.abs(d0.y) * 1000);
    }
    this.minRadius = minR;
    this.maxGrade = maxG;
    // Komfort-Querbeschleunigung 0,8 m/s² → v = sqrt(a·r)
    this.speedLimit = Math.min(this.spec.maxSpeed, Math.sqrt(0.8 * minR));
  }

  /** Bézier-Parameter t für Bogenlänge s. */
  tAt(s: number): number {
    const L = this.length;
    if (s <= 0) return 0; if (s >= L) return 1;
    const lut = this.lut; let lo = 0, hi = lut.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (lut[m] < s) lo = m; else hi = m; }
    const f = (s - lut[lo]) / (lut[hi] - lut[lo] || 1);
    return (lo + f) / (lut.length - 1);
  }
  posAt(s: number): Vec3 { return bezier(this.p0, this.p1, this.p2, this.p3, this.tAt(s)); }
  /** 3D-Einheitstangente in Richtung a→b */
  tangentAt(s: number): Vec3 { return norm(bezierDeriv(this.p0, this.p1, this.p2, this.p3, this.tAt(s))); }
  /** Steigung (dy/ds) an Stelle s in Richtung a→b */
  gradeAt(s: number): number { return this.tangentAt(s).y; }

  /** Polyline zum Rendern/Planieren. */
  sample(step: number): { p: Vec3; t: Vec3; s: number }[] {
    const n = Math.max(2, Math.ceil(this.length / step));
    const out = [];
    for (let i = 0; i <= n; i++) { const s = (i / n) * this.length; out.push({ p: this.posAt(s), t: this.tangentAt(s), s }); }
    return out;
  }
  other(nodeId: number) { return this.a === nodeId ? this.b : this.a; }
}

export interface SegmentGeometryCheck {
  ok: boolean;
  reason?: string;
  minRadius: number;
  maxGrade: number;
  length: number;
}

export const TRACK_SPECS: Record<string, TrackSpec> = {
  standard: { maxSpeed: 120 / 3.6, electrified: false, kind: 'standard' },
  electric: { maxSpeed: 160 / 3.6, electrified: true, kind: 'standard' },
  highspeed: { maxSpeed: 300 / 3.6, electrified: true, kind: 'highspeed' },
};

export const MIN_RADIUS = 70; // m
export const MAX_GRADE = 40; // Promille

/** Gerichtetes Segment: dir=+1 von a nach b, dir=-1 von b nach a. */
export interface DirSeg { seg: number; dir: 1 | -1 }

export class TrackGraph {
  nodes = new Map<number, TrackNode>();
  segments = new Map<number, TrackSegment>();
  private nextNode = 1;
  private nextSeg = 1;
  version = 0; // erhöht bei jeder Änderung (Caches, Pfade invalidieren)
  listeners: ((e: { type: 'add' | 'remove'; seg: TrackSegment }) => void)[] = [];

  addNode(pos: Vec3, dir: Vec3, id?: number): TrackNode {
    const n: TrackNode = { id: id ?? this.nextNode++, pos: { ...pos }, dir: flatDir(dir), plus: [], minus: [] };
    this.nextNode = Math.max(this.nextNode, n.id + 1);
    this.nodes.set(n.id, n);
    return n;
  }

  /** Abgangsrichtung eines Knotens auf Seite s */
  static sideDir(n: TrackNode, s: Side): Vec3 { return scale(n.dir, s); }

  /**
   * Erzeugt ein Segment zwischen zwei Knotenseiten. Die Kurvenform ergibt sich
   * aus den Knotentangenten (tangentenstetige Übergänge = keine Knicke).
   */
  connect(aId: number, sa: Side, bId: number, sb: Side, spec: TrackSpec, id?: number): TrackSegment {
    const geo = TrackGraph.controlPoints(this.nodes.get(aId)!, sa, this.nodes.get(bId)!, sb);
    return this.addSegmentRaw(aId, sa, bId, sb, geo, spec, id);
  }

  addSegmentRaw(aId: number, sa: Side, bId: number, sb: Side, cp: [Vec3, Vec3, Vec3, Vec3], spec: TrackSpec, id?: number): TrackSegment {
    const seg = new TrackSegment(id ?? this.nextSeg++, aId, sa, bId, sb, cp[0], cp[1], cp[2], cp[3], spec);
    this.nextSeg = Math.max(this.nextSeg, seg.id + 1);
    this.segments.set(seg.id, seg);
    const a = this.nodes.get(aId)!, b = this.nodes.get(bId)!;
    (sa === 1 ? a.plus : a.minus).push(seg.id);
    (sb === 1 ? b.plus : b.minus).push(seg.id);
    this.version++;
    this.listeners.forEach((f) => f({ type: 'add', seg }));
    return seg;
  }

  static controlPoints(a: TrackNode, sa: Side, b: TrackNode, sb: Side): [Vec3, Vec3, Vec3, Vec3] {
    const da = TrackGraph.sideDir(a, sa), db = TrackGraph.sideDir(b, sb);
    const d = Math.max(1, len2d(sub(b.pos, a.pos)));
    // Kontrollpunktabstand: Annäherung an Kreisbogen
    const cosang = clamp(-(da.x * db.x + da.z * db.z), -1, 1);
    const ang = Math.acos(cosang);
    // Kreisbogen-Näherung: Henkellänge = 4/3·tan(θ/4)·R mit R = d / (2·sin(θ/2))
    const k = ang < 1e-3 ? d / 3 : (4 / 3) * Math.tan(ang / 4) * d / (2 * Math.sin(ang / 2));
    const kk = clamp(isFinite(k) ? k : d / 3, d * 0.2, d * 0.7);
    const p1 = add(a.pos, scale(da, kk)), p2 = add(b.pos, scale(db, kk));
    // Höhe der Kontrollpunkte linear interpolieren → gleichmäßige Steigung
    p1.y = lerp(a.pos.y, b.pos.y, 1 / 3); p2.y = lerp(a.pos.y, b.pos.y, 2 / 3);
    return [{ ...a.pos }, p1, p2, { ...b.pos }];
  }

  removeSegment(id: number, keepNodes = false) {
    const seg = this.segments.get(id); if (!seg) return;
    this.segments.delete(id);
    for (const [nid, s] of [[seg.a, seg.sa], [seg.b, seg.sb]] as [number, Side][]) {
      const n = this.nodes.get(nid); if (!n) continue;
      const arr = s === 1 ? n.plus : n.minus; const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1);
      if (!keepNodes && n.plus.length === 0 && n.minus.length === 0) this.nodes.delete(nid);
    }
    this.version++;
    this.listeners.forEach((f) => f({ type: 'remove', seg }));
  }

  /**
   * Teilt ein Segment an Bogenlänge s (de-Casteljau) und erzeugt dort einen Knoten.
   * Grundlage für Weichen: an diesem Knoten können anschließend weitere Gleise abzweigen.
   */
  splitSegment(segId: number, s: number): TrackNode | null {
    const seg = this.segments.get(segId); if (!seg) return null;
    if (s < 5 || s > seg.length - 5) return null;
    const t = seg.tAt(s);
    const { p0, p1, p2, p3 } = seg;
    const a = lerpV(p0, p1, t), b = lerpV(p1, p2, t), c = lerpV(p2, p3, t);
    const d = lerpV(a, b, t), e = lerpV(b, c, t), m = lerpV(d, e, t);
    const tan = flatDir(sub(e, d));
    const node = this.addNode(m, tan);
    const spec = seg.spec, stationId = seg.stationId;
    this.removeSegment(segId, true);
    // Knoten-Tangente zeigt in Richtung a→b; Teil 1 endet an Seite -1 (kommt aus -t), Teil 2 beginnt an Seite +1
    const s1 = this.addSegmentRaw(seg.a, seg.sa, node.id, -1, [p0, a, d, m], spec);
    const s2 = this.addSegmentRaw(node.id, 1, seg.b, seg.sb, [m, e, c, p3], spec);
    s1.stationId = stationId; s2.stationId = stationId;
    return node;
  }

  /** Segmente, die man beim Verlassen von Knoten n über Seite s befahren kann. */
  exits(nodeId: number, side: Side): DirSeg[] {
    const n = this.nodes.get(nodeId); if (!n) return [];
    const arr = side === 1 ? n.plus : n.minus;
    return arr.map((sid) => { const sg = this.segments.get(sid)!; return { seg: sid, dir: (sg.a === nodeId && sg.sa === side ? 1 : -1) as 1 | -1 }; });
  }
  /** Endknoten und Einfahrseite eines gerichteten Segments. */
  endOf(ds: DirSeg): { node: number; side: Side } {
    const s = this.segments.get(ds.seg)!;
    return ds.dir === 1 ? { node: s.b, side: s.sb } : { node: s.a, side: s.sa };
  }
  startOf(ds: DirSeg): { node: number; side: Side } {
    const s = this.segments.get(ds.seg)!;
    return ds.dir === 1 ? { node: s.a, side: s.sa } : { node: s.b, side: s.sb };
  }
  /** Nachfolger eines gerichteten Segments (über den Endknoten hinweg). */
  next(ds: DirSeg): DirSeg[] {
    const e = this.endOf(ds);
    return this.exits(e.node, (-e.side) as Side);
  }
  /** Position auf gerichtetem Segment (Distanz ab Start in Fahrtrichtung). */
  posOn(ds: DirSeg, d: number): Vec3 { const s = this.segments.get(ds.seg)!; return s.posAt(ds.dir === 1 ? d : s.length - d); }
  tanOn(ds: DirSeg, d: number): Vec3 { const s = this.segments.get(ds.seg)!; const t = s.tangentAt(ds.dir === 1 ? d : s.length - d); return ds.dir === 1 ? t : { x: -t.x, y: -t.y, z: -t.z }; }
  segLen(id: number) { return this.segments.get(id)?.length ?? 0; }

  /** Nächster Punkt auf dem Gleisnetz (für Werkzeuge). */
  nearest(p: Vec3, maxDist: number): { seg: TrackSegment; s: number; d: number; pos: Vec3 } | null {
    let best: { seg: TrackSegment; s: number; d: number; pos: Vec3 } | null = null;
    this.segments.forEach((seg) => {
      // Bounding-Check
      const minX = Math.min(seg.p0.x, seg.p1.x, seg.p2.x, seg.p3.x) - maxDist, maxX = Math.max(seg.p0.x, seg.p1.x, seg.p2.x, seg.p3.x) + maxDist;
      const minZ = Math.min(seg.p0.z, seg.p1.z, seg.p2.z, seg.p3.z) - maxDist, maxZ = Math.max(seg.p0.z, seg.p1.z, seg.p2.z, seg.p3.z) + maxDist;
      if (p.x < minX || p.x > maxX || p.z < minZ || p.z > maxZ) return;
      const n = Math.ceil(seg.length / 2);
      for (let i = 0; i <= n; i++) {
        const s = (i / n) * seg.length, q = seg.posAt(s);
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < maxDist && (!best || d < best.d)) best = { seg, s, d, pos: q };
      }
    });
    return best;
  }
  nearestNode(p: Vec3, maxDist: number): TrackNode | null {
    let best: TrackNode | null = null, bd = maxDist;
    this.nodes.forEach((n) => { const d = Math.hypot(n.pos.x - p.x, n.pos.z - p.z); if (d < bd) { bd = d; best = n; } });
    return best;
  }

  serialize() {
    return {
      nodes: [...this.nodes.values()].map((n) => ({ id: n.id, pos: n.pos, dir: n.dir })),
      segments: [...this.segments.values()].map((s) => ({ id: s.id, a: s.a, sa: s.sa, b: s.b, sb: s.sb, cp: [s.p0, s.p1, s.p2, s.p3], spec: s.spec, st: s.stationId })),
    };
  }
  load(data: ReturnType<TrackGraph['serialize']>) {
    this.nodes.clear(); this.segments.clear();
    for (const n of data.nodes) this.addNode(n.pos, n.dir, n.id);
    for (const s of data.segments) {
      const seg = this.addSegmentRaw(s.a, s.sa as Side, s.b, s.sb as Side, s.cp as [Vec3, Vec3, Vec3, Vec3], s.spec, s.id);
      seg.stationId = s.st;
    }
  }
}
