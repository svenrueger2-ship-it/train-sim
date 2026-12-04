/**
 * Gleisbau-Planung: Aus Start-/Endanker wird eine tangentenstetige Kurve erzeugt,
 * Radius und Steigung geprüft, Brücken/Tunnel erkannt und Kosten berechnet.
 * Reine Logik → testbar und von Werkzeugen (UI) wie KI-Firmen nutzbar.
 */
import { add, clamp, dist2d, dot, flatDir, scale, sub, Vec3, v3 } from '../../core/math';
import { Terrain, WATER_LEVEL } from '../world/Terrain';
import { MAX_GRADE, MIN_RADIUS, Side, Structure, TrackGraph, TrackSegment, TrackSpec } from './TrackGraph';

export const STRUCT_STEP = 5;
export const TRACK_COST_PER_M: Record<string, number> = { standard: 320, electric: 470, highspeed: 950 };
const EARTH_COST = 6; // €/m³
const BRIDGE_COST = 2600; // €/m
const TUNNEL_COST = 5200; // €/m
export const RAIL_HEIGHT = 0.55; // Schienenoberkante über Planum

/** Anker: bestehender Knoten, Punkt auf bestehendem Segment oder freier Geländepunkt. */
export type Anchor =
  | { kind: 'node'; node: number }
  | { kind: 'segment'; seg: number; s: number }
  | { kind: 'free'; pos: Vec3 };

export interface TrackPlan {
  start: Anchor; end: Anchor;
  /** Abgangsrichtung am Start und am Ende (jeweils vom Knoten weg in die Strecke) */
  p0: Vec3; d0: Vec3; p3: Vec3; d3: Vec3;
  cp: [Vec3, Vec3, Vec3, Vec3];
  length: number; minRadius: number; maxGrade: number;
  structures: Structure[];
  cost: number; earthwork: number; bridgeLen: number; tunnelLen: number;
  valid: boolean; reason?: string;
}

function anchorPos(g: TrackGraph, a: Anchor): { pos: Vec3; tangent?: Vec3 } {
  if (a.kind === 'node') { const n = g.nodes.get(a.node)!; return { pos: { ...n.pos }, tangent: n.dir }; }
  if (a.kind === 'segment') { const s = g.segments.get(a.seg)!; const t = s.tangentAt(a.s); return { pos: s.posAt(a.s), tangent: flatDir(t) }; }
  return { pos: { ...a.pos } };
}

export function planTrack(g: TrackGraph, terrain: Terrain, start: Anchor, end: Anchor, spec: TrackSpec, opts: { heightOffset?: number; startDir?: Vec3 } = {}): TrackPlan {
  const A = anchorPos(g, start), B = anchorPos(g, end);
  const chord = flatDir(sub(B.pos, A.pos));
  // Startrichtung: bei Gleisanschluss entlang der Tangente in Richtung Ziel
  let d0: Vec3;
  if (A.tangent) d0 = dot(A.tangent, chord) >= 0 ? A.tangent : scale(A.tangent, -1);
  else d0 = opts.startDir ? flatDir(opts.startDir) : chord;
  // Endrichtung (vom Endknoten weg zurück in die Strecke)
  let d3: Vec3;
  if (B.tangent) d3 = dot(B.tangent, chord) <= 0 ? B.tangent : scale(B.tangent, -1);
  else {
    // Kreisbogen: Ankunftsrichtung = Spiegelung von d0 an der Sehne
    const c = chord, k = 2 * dot(c, d0);
    const arrive = flatDir(sub(scale(c, k), d0));
    d3 = scale(arrive, -1);
  }
  const p0 = { ...A.pos }, p3 = { ...B.pos };
  const L2d = dist2d(p0, p3);
  // Höhen
  if (start.kind === 'free') p0.y = terrain.heightAt(p0.x, p0.z) + RAIL_HEIGHT;
  if (end.kind === 'free') {
    const want = terrain.heightAt(p3.x, p3.z) + RAIL_HEIGHT + (opts.heightOffset ?? 0);
    const maxDy = (MAX_GRADE / 1000) * L2d * 0.95;
    p3.y = clamp(want, p0.y - maxDy, p0.y + maxDy);
    if (p3.y < WATER_LEVEL + 1.2 + RAIL_HEIGHT) p3.y = Math.max(p3.y, Math.min(p0.y + maxDy, WATER_LEVEL + 3));
  }
  const fake = (pos: Vec3, dir: Vec3) => ({ id: -1, pos, dir, plus: [], minus: [] });
  const cp = TrackGraph.controlPoints(fake(p0, d0), 1, fake(p3, d3), 1);
  const seg = new TrackSegment(-1, -1, 1, -1, 1, cp[0], cp[1], cp[2], cp[3], spec);
  // Strukturen erkennen
  const structures: Structure[] = [];
  let bridgeLen = 0, tunnelLen = 0;
  const n = Math.max(1, Math.ceil(seg.length / STRUCT_STEP));
  const pts: { p: Vec3; skip?: boolean }[] = [];
  for (let i = 0; i <= n; i++) {
    const p = seg.posAt((i / n) * seg.length);
    const th = terrain.heightAt(p.x, p.z);
    const rail = p.y - RAIL_HEIGHT;
    let s: Structure = 'ground';
    if (rail - th > 7 || th < WATER_LEVEL + 0.5) s = 'bridge';
    else if (th - rail > 10) s = 'tunnel';
    structures.push(s);
    if (s === 'bridge') bridgeLen += seg.length / n; if (s === 'tunnel') tunnelLen += seg.length / n;
    pts.push({ p, skip: s !== 'ground' });
  }
  // kurze Strukturinseln glätten
  for (let i = 1; i < structures.length - 1; i++) if (structures[i - 1] === structures[i + 1] && structures[i] !== structures[i - 1]) structures[i] = structures[i - 1];
  const earthwork = terrain.gradeAlong(pts, 6, 9, false);
  const base = TRACK_COST_PER_M[spec.kind === 'highspeed' ? 'highspeed' : spec.electrified ? 'electric' : 'standard'];
  const cost = Math.round(seg.length * base + earthwork * EARTH_COST + bridgeLen * BRIDGE_COST + tunnelLen * TUNNEL_COST);
  let valid = true, reason: string | undefined;
  if (seg.length < 8) { valid = false; reason = 'Zu kurz'; }
  else if (start.kind === 'segment' && end.kind === 'segment' && start.seg === end.seg) { valid = false; reason = 'Start und Ziel auf demselben Gleisstück'; }
  else if (start.kind === 'node' && end.kind === 'node' && start.node === end.node) { valid = false; reason = 'Start = Ziel'; }
  else if (seg.minRadius < MIN_RADIUS) { valid = false; reason = `Kurvenradius zu eng (${Math.round(seg.minRadius)} m < ${MIN_RADIUS} m)`; }
  else if (seg.maxGrade > MAX_GRADE + 2) { valid = false; reason = `Steigung zu groß (${(seg.maxGrade / 10).toFixed(1)} %)`; }
  else if (!terrain.inBounds(p3.x, p3.z, 20)) { valid = false; reason = 'Außerhalb der Karte'; }
  return { start, end, p0, d0, p3, d3, cp, length: seg.length, minRadius: seg.minRadius, maxGrade: seg.maxGrade, structures, cost, earthwork, bridgeLen, tunnelLen, valid, reason };
}

/** Setzt einen Plan im Gleisgraphen um (Knoten anlegen/Segmente teilen/Gelände planieren). */
export function commitTrack(g: TrackGraph, terrain: Terrain, plan: TrackPlan, spec: TrackSpec): { seg: TrackSegment; endNode: number; endSide: Side } {
  const resolve = (a: Anchor, pos: Vec3, out: Vec3): { node: number; side: Side } => {
    let nodeId: number;
    if (a.kind === 'node') nodeId = a.node;
    else if (a.kind === 'segment') nodeId = g.splitSegment(a.seg, a.s)!.id;
    else nodeId = g.addNode(pos, out).id;
    const n = g.nodes.get(nodeId)!;
    const side: Side = dot(n.dir, out) >= 0 ? 1 : -1;
    return { node: nodeId, side };
  };
  const a = resolve(plan.start, plan.p0, plan.d0);
  // Segment-Anker am Ende: Teilung kann die Startknoten-IDs nicht verändern
  const b = resolve(plan.end, plan.p3, plan.d3);
  const na = g.nodes.get(a.node)!, nb = g.nodes.get(b.node)!;
  const cp: [Vec3, Vec3, Vec3, Vec3] = [{ ...na.pos }, add(na.pos, sub(plan.cp[1], plan.cp[0])), add(nb.pos, sub(plan.cp[2], plan.cp[3])), { ...nb.pos }];
  const seg = g.addSegmentRaw(a.node, a.side, b.node, b.side, cp, spec);
  seg.structures = plan.structures;
  const pts = seg.sample(STRUCT_STEP).map((s, i) => ({ p: s.p, skip: (plan.structures[Math.min(i, plan.structures.length - 1)] ?? 'ground') !== 'ground' }));
  terrain.gradeAlong(pts, 6, 9, true);
  return { seg, endNode: b.node, endSide: (-b.side) as Side };
}

export function straightSegmentStructures(seg: TrackSegment, terrain: Terrain): Structure[] {
  const n = Math.max(1, Math.ceil(seg.length / STRUCT_STEP)); const out: Structure[] = [];
  for (let i = 0; i <= n; i++) { const p = seg.posAt((i / n) * seg.length); const th = terrain.heightAt(p.x, p.z); out.push(p.y - RAIL_HEIGHT - th > 7 || th < WATER_LEVEL + 0.5 ? 'bridge' : th - p.y > 10 ? 'tunnel' : 'ground'); }
  return out;
}
export { v3 };
