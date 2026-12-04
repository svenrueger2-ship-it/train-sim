/**
 * Bauwerkzeuge. Jedes Werkzeug verarbeitet Mausereignisse auf dem Gelände und
 * ruft ausschließlich die öffentliche Bau-API der Simulation (World) auf.
 */
import * as THREE from 'three';
import { Vec3 } from '../core/math';
import { INDUSTRY_TYPES } from '../sim/economy/IndustryTypes';
import { Anchor, TrackPlan } from '../sim/rail/TrackBuilder';
import { Side, TRACK_SPECS, TrackSpec } from '../sim/rail/TrackGraph';
import { fmtMoney, obbOverlap, stationOBB, World } from '../sim/World';
import { TrackView } from '../render/TrackView';

export type ToolId = 'select' | 'track' | 'station' | 'signal' | 'bulldoze' | 'industry';

export interface ToolContext {
  world: World;
  trackView: TrackView;
  scene: THREE.Scene;
  hint: (text: string, kind?: 'info' | 'bad' | 'good') => void;
  onBuilt: () => void;
}

export abstract class Tool {
  constructor(protected ctx: ToolContext) {}
  abstract readonly id: ToolId;
  move(_p: Vec3 | null, _e: PointerEvent) {}
  click(_p: Vec3 | null, _e: PointerEvent) {}
  cancel() {}
  key(_e: KeyboardEvent) {}
  activate() {}
  deactivate() { this.cancel(); }
}

// ---------------------------------------------------------------- Gleisbau
export class TrackTool extends Tool {
  readonly id = 'track';
  spec: TrackSpec = TRACK_SPECS.standard;
  specName: 'standard' | 'electric' | 'highspeed' = 'standard';
  private start: Anchor | null = null;
  private plan: TrackPlan | null = null;
  private heightOffset = 0;
  private marker: THREE.Mesh;

  constructor(ctx: ToolContext) {
    super(ctx);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(3, 4.2, 24), new THREE.MeshBasicMaterial({ color: 0xfacc15, depthWrite: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    this.marker.rotation.x = -Math.PI / 2; this.marker.renderOrder = 11; this.marker.visible = false;
    ctx.scene.add(this.marker);
  }
  setSpec(name: 'standard' | 'electric' | 'highspeed') { this.specName = name; this.spec = TRACK_SPECS[name]; }

  private anchorAt(p: Vec3): Anchor {
    const g = this.ctx.world.graph;
    const n = g.nearestNode(p, 9);
    if (n) return { kind: 'node', node: n.id };
    const s = g.nearest(p, 5);
    if (s) return { kind: 'segment', seg: s.seg.id, s: s.s };
    return { kind: 'free', pos: { ...p } };
  }
  private anchorPos(a: Anchor): Vec3 {
    const g = this.ctx.world.graph;
    if (a.kind === 'node') return g.nodes.get(a.node)!.pos;
    if (a.kind === 'segment') return g.segments.get(a.seg)!.posAt(a.s);
    return a.pos;
  }

  move(p: Vec3 | null) {
    if (!p) return;
    const a = this.anchorAt(p);
    const ap = this.anchorPos(a);
    this.marker.visible = true; this.marker.position.set(ap.x, (a.kind === 'free' ? this.ctx.world.terrain.heightAt(ap.x, ap.z) : ap.y) + 0.8, ap.z);
    (this.marker.material as THREE.MeshBasicMaterial).color.set(a.kind === 'free' ? 0xffffff : 0xfacc15);
    if (!this.start) { this.ctx.hint(`Gleisbau (${this.specName === 'standard' ? 'Normalspur' : this.specName === 'electric' ? 'elektrifiziert' : 'Schnellfahrstrecke'}): Startpunkt anklicken – an Gleisende oder bestehendes Gleis (Weiche). [1/2/3] Gleistyp`); this.ctx.trackView.showPreview(null, true); return; }
    this.plan = this.ctx.world.planTrack(this.start, a, this.spec, { heightOffset: this.heightOffset });
    const pl = this.plan;
    this.ctx.trackView.showPreview(pl.cp, pl.valid);
    const parts = [`Länge ${Math.round(pl.length)} m`, `Radius ${isFinite(pl.minRadius) ? Math.round(pl.minRadius) + ' m' : 'gerade'}`, `Steigung ${(pl.maxGrade / 10).toFixed(1)} %`, `max. ${Math.round(Math.min(this.spec.maxSpeed, Math.sqrt(0.8 * pl.minRadius)) * 3.6)} km/h`];
    if (pl.bridgeLen > 1) parts.push(`Brücke ${Math.round(pl.bridgeLen)} m`);
    if (pl.tunnelLen > 1) parts.push(`Tunnel ${Math.round(pl.tunnelLen)} m`);
    parts.push(`Kosten ${fmtMoney(pl.cost * this.ctx.world.costFactor)}`);
    if (this.heightOffset) parts.push(`Höhe ${this.heightOffset > 0 ? '+' : ''}${this.heightOffset} m`);
    this.ctx.hint((pl.valid ? '' : `⚠ ${pl.reason} · `) + parts.join(' · ') + ' · [Bild↑/↓] Höhe · Rechtsklick: Abbrechen', pl.valid ? 'info' : 'bad');
  }
  click(p: Vec3 | null) {
    if (!p) return;
    if (!this.start) { this.start = this.anchorAt(p); return; }
    if (!this.plan || !this.plan.valid) return;
    const r = this.ctx.world.buildTrack(this.plan, this.spec);
    if (r) {
      this.start = { kind: 'node', node: r.endNode };
      this.heightOffset = 0;
      this.ctx.onBuilt();
      this.ctx.trackView.showPreview(null, true);
    }
  }
  cancel() { this.start = null; this.plan = null; this.heightOffset = 0; this.ctx.trackView.showPreview(null, true); }
  deactivate() { this.cancel(); this.marker.visible = false; }
  key(e: KeyboardEvent) {
    if (e.key === 'PageUp' || e.key === ']') this.heightOffset += 2;
    if (e.key === 'PageDown' || e.key === '[') this.heightOffset -= 2;
    if (e.key === '1') this.setSpec('standard'); if (e.key === '2') this.setSpec('electric'); if (e.key === '3') this.setSpec('highspeed');
  }
}

// ---------------------------------------------------------------- Bahnhof
export class StationTool extends Tool {
  readonly id = 'station';
  angle = 0; tracks = 2; length = 180;
  private ghost: THREE.Mesh;
  private pos: Vec3 | null = null;
  constructor(ctx: ToolContext) {
    super(ctx);
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ghost.visible = false; ctx.scene.add(this.ghost);
  }
  move(p: Vec3 | null) {
    if (!p) return; this.pos = p;
    const o = stationOBB(p, this.angle, this.tracks, this.length);
    const blocked = this.ctx.world.footprints().some((f) => obbOverlap(f, o));
    this.ghost.visible = true; this.ghost.scale.set(o.l, 6, o.w);
    this.ghost.position.set(o.c.x, this.ctx.world.terrain.heightAt(p.x, p.z) + 3, o.c.z); this.ghost.rotation.y = -this.angle;
    (this.ghost.material as THREE.MeshBasicMaterial).color.set(blocked ? 0xef4444 : 0x60a5fa);
    const cost = (120_000 + this.tracks * this.length * 900) * this.ctx.world.costFactor;
    this.ctx.hint(`Güterbahnhof: ${this.tracks} Gleise · ${this.length} m · ${fmtMoney(cost)} · [R] drehen · [T] Gleisanzahl · [L] Länge · Einzugsbereich 320 m`, blocked ? 'bad' : 'info');
  }
  click(p: Vec3 | null) { if (!p) return; if (this.ctx.world.buildStation(p, this.angle, this.tracks, this.length)) this.ctx.onBuilt(); }
  key(e: KeyboardEvent) {
    if (e.key.toLowerCase() === 'r') this.angle = (this.angle + (e.shiftKey ? -1 : 1) * Math.PI / 12) % (Math.PI * 2);
    if (e.key.toLowerCase() === 't') this.tracks = this.tracks % 4 + 1;
    if (e.key.toLowerCase() === 'l') this.length = this.length >= 300 ? 120 : this.length + 60;
    if (this.pos) this.move(this.pos);
  }
  deactivate() { this.ghost.visible = false; }
}

// ---------------------------------------------------------------- Signale
export class SignalTool extends Tool {
  readonly id = 'signal';
  private marker: THREE.ArrowHelper;
  private target: { node?: number; seg?: number; s?: number; side: Side } | null = null;
  constructor(ctx: ToolContext) {
    super(ctx);
    this.marker = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 14, 0xf43f5e, 5, 3.5); this.marker.visible = false; ctx.scene.add(this.marker);
  }
  move(p: Vec3 | null) {
    if (!p) return;
    const g = this.ctx.world.graph;
    const n = g.nearestNode(p, 14);
    let pos: Vec3, dir: Vec3;
    if (n) {
      const d = (p.x - n.pos.x) * n.dir.x + (p.z - n.pos.z) * n.dir.z;
      const side: Side = d > 0 ? -1 : 1; // Maus auf der Wartezone → Signal gilt für Fahrt in Richtung `side`
      this.target = { node: n.id, side }; pos = n.pos; dir = { x: n.dir.x * side, y: 0, z: n.dir.z * side };
    } else {
      const s = g.nearest(p, 6);
      if (!s) { this.target = null; this.marker.visible = false; this.ctx.hint('Signal: Gleisknoten oder Gleis anklicken. Die Pfeilrichtung zeigt die gesicherte Fahrtrichtung.'); return; }
      const t = s.seg.tangentAt(s.s); const fwd = (p.x - s.pos.x) * t.x + (p.z - s.pos.z) * t.z;
      const side: Side = fwd > 0 ? -1 : 1;
      this.target = { seg: s.seg.id, s: s.s, side }; pos = s.pos; dir = { x: t.x * side, y: 0, z: t.z * side };
    }
    this.marker.visible = true; this.marker.position.set(pos.x - dir.x * 7, pos.y + 2, pos.z - dir.z * 7); this.marker.setDirection(new THREE.Vector3(dir.x, 0, dir.z).normalize());
    const has = this.target.node != null && this.ctx.world.lock.signalAt(this.target.node, this.target.side);
    this.ctx.hint(`${has ? 'Signal entfernen' : 'Blocksignal setzen (18.000 €)'} – Züge in Pfeilrichtung warten hier, bis der nächste Block frei ist. Für Gegenrichtung Maus auf andere Seite.`);
  }
  click() {
    const t = this.target; if (!t) return;
    const w = this.ctx.world;
    let node = t.node;
    if (node == null && t.seg != null) {
      if (w.lock.segOwner.has(t.seg)) { w.message('Gleis ist belegt.', 'warn'); return; }
      const n = w.graph.splitSegment(t.seg, t.s!); if (!n) return; node = n.id;
      const side = t.side; // Knoten-Tangente zeigt in Segmentrichtung a→b
      w.toggleSignal(node, side);
    } else w.toggleSignal(node!, t.side);
    this.ctx.onBuilt();
  }
  deactivate() { this.marker.visible = false; }
}

// ---------------------------------------------------------------- Abriss
export class BulldozeTool extends Tool {
  readonly id = 'bulldoze';
  private hover: number | null = null;
  move(p: Vec3 | null) {
    if (!p) return;
    const s = this.ctx.world.graph.nearest(p, 6);
    this.hover = s?.seg.id ?? null;
    this.ctx.trackView.highlightSeg(this.hover);
    this.ctx.hint(this.hover ? `Gleisstück abreißen (${Math.round(s!.seg.length)} m) – Rückerstattung ${fmtMoney(s!.seg.length * 30)}` : 'Abriss: Gleisstück anklicken.');
  }
  click() { if (this.hover != null && this.ctx.world.removeSegment(this.hover)) { this.hover = null; this.ctx.trackView.highlightSeg(null); this.ctx.onBuilt(); } }
  deactivate() { this.ctx.trackView.highlightSeg(null); }
}

// ---------------------------------------------------------------- Industrie
export class IndustryTool extends Tool {
  readonly id = 'industry';
  typeId = 'coal_mine'; angle = 0;
  private ghost: THREE.Mesh;
  constructor(ctx: ToolContext) {
    super(ctx);
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ghost.visible = false; ctx.scene.add(this.ghost);
  }
  move(p: Vec3 | null) {
    if (!p) return;
    const t = INDUSTRY_TYPES[this.typeId];
    const blocked = this.ctx.world.collidesOBB({ c: p, a: this.angle, l: t.footprint.l, w: t.footprint.w });
    this.ghost.visible = true; this.ghost.scale.set(t.footprint.l, 20, t.footprint.w);
    this.ghost.position.set(p.x, this.ctx.world.terrain.heightAt(p.x, p.z) + 10, p.z); this.ghost.rotation.y = -this.angle;
    (this.ghost.material as THREE.MeshBasicMaterial).color.set(blocked ? 0xef4444 : 0xf59e0b);
    const rec = t.recipe;
    const fmt = (r: Record<string, number>) => Object.entries(r).map(([g, a]) => `${a} ${g}`).join(' + ') || '—';
    this.ctx.hint(`${t.name}: ${fmt(rec.inputs)} → ${fmt(rec.outputs)} · ${fmtMoney(t.buildCost * this.ctx.world.costFactor)} · [R] drehen`, blocked ? 'bad' : 'info');
  }
  click(p: Vec3 | null) { if (p && this.ctx.world.buildIndustry(this.typeId, p, this.angle, 'player')) this.ctx.onBuilt(); }
  key(e: KeyboardEvent) { if (e.key.toLowerCase() === 'r') this.angle = (this.angle + Math.PI / 12) % (Math.PI * 2); }
  deactivate() { this.ghost.visible = false; }
}

export class SelectTool extends Tool {
  readonly id = 'select';
  move() { this.ctx.hint('Objekt anklicken für Details · Rechte Maustaste: Kamera drehen · Mausrad: Zoom · WASD: bewegen'); }
}
