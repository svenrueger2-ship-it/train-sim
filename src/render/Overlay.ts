/**
 * Informationsansichten: Gleisnetz, Zugverkehr, Warenströme, Produktionsketten, Energie, Signale.
 * Zeigt jederzeit, woher Waren kommen und wohin sie fließen.
 */
import * as THREE from 'three';
import { GOODS } from '../sim/economy/Goods';
import { World } from '../sim/World';
import { sweep } from './TrackView';

export type ViewMode = 'none' | 'tracks' | 'traffic' | 'flows' | 'chains' | 'economy' | 'supply' | 'energy' | 'signals';

const TRAIN_COLORS = [0xf97316, 0x22d3ee, 0xa3e635, 0xe879f9, 0xfacc15, 0x60a5fa, 0xf43f5e, 0x34d399];

export class Overlay {
  group = new THREE.Group();
  mode: ViewMode = 'none';
  private dynamic = new THREE.Group();
  private flowDots: { curve: THREE.QuadraticBezierCurve3; mesh: THREE.Mesh; t: number; sp: number }[] = [];
  private timer = 0;

  constructor(private world: World) { this.group.add(this.dynamic); }

  setMode(m: ViewMode) { this.mode = m; this.timer = 0; this.rebuild(); }

  private clear() {
    this.dynamic.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
    this.dynamic.clear(); this.flowDots = [];
  }

  private segRibbon(segId: number, color: number, width = 3.2, lift = 0.6) {
    const s = this.world.graph.segments.get(segId); if (!s) return;
    const m = new THREE.Mesh(sweep(s.sample(3), [[-width / 2, lift], [width / 2, lift]]), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = 8; this.dynamic.add(m);
  }

  private arc(a: THREE.Vector3, b: THREE.Vector3, color: string, thickness: number, dots: number) {
    const mid = a.clone().add(b).multiplyScalar(0.5); mid.y += 60 + a.distanceTo(b) * 0.18;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, thickness, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
    tube.renderOrder = 9; this.dynamic.add(tube);
    for (let i = 0; i < dots; i++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(thickness * 2.2, 10, 8), new THREE.MeshBasicMaterial({ color }));
      d.renderOrder = 10; this.dynamic.add(d);
      this.flowDots.push({ curve, mesh: d, t: i / dots, sp: 0.12 });
    }
  }

  rebuild() {
    this.clear();
    const w = this.world;
    switch (this.mode) {
      case 'tracks': {
        for (const s of w.graph.segments.values()) {
          const v = s.speedLimit * 3.6;
          const c = v >= 140 ? 0x22c55e : v >= 100 ? 0x84cc16 : v >= 70 ? 0xfacc15 : v >= 45 ? 0xf97316 : 0xef4444;
          this.segRibbon(s.id, s.stationId != null ? 0x60a5fa : c);
        }
        break;
      }
      case 'traffic': case 'signals': {
        const ids = [...w.trains.keys()];
        for (const [seg, tid] of w.lock.segOwner) this.segRibbon(seg, TRAIN_COLORS[ids.indexOf(tid) % TRAIN_COLORS.length], 3.6, 0.8);
        if (this.mode === 'signals') {
          for (const s of w.lock.signals.values()) {
            const n = w.graph.nodes.get(s.node); if (!n) continue;
            const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 0.6, 8, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, depthWrite: false }));
            ring.rotation.x = Math.PI / 2; ring.position.set(n.pos.x, n.pos.y + 1, n.pos.z); ring.renderOrder = 9; this.dynamic.add(ring);
          }
        }
        break;
      }
      case 'flows': {
        // Aggregierte Warenströme der letzten Zeit (Lieferungen) + aktuell beladene Züge
        const agg = new Map<string, { from: number; to: number; good: string; amount: number }>();
        const since = w.time - 12 * 60;
        for (const d of w.deliveries) { if (d.t < since || d.from == null) continue; const k = `${d.from}-${d.to}-${d.good}`; const e = agg.get(k) ?? { from: d.from, to: d.to, good: d.good, amount: 0 }; e.amount += d.amount; agg.set(k, e); }
        for (const t of w.trains.values()) {
          const next = t.orders[t.orderIdx]; if (!next) continue;
          for (const v of t.vehicles) if (v.cargo.good && v.cargo.origin != null && v.cargo.amount > 0) { const k = `${v.cargo.origin}-${next.station}-${v.cargo.good}`; const e = agg.get(k) ?? { from: v.cargo.origin, to: next.station, good: v.cargo.good, amount: 0 }; e.amount += v.cargo.amount; agg.set(k, e); }
        }
        for (const e of agg.values()) {
          const a = w.stations.get(e.from), b = w.stations.get(e.to); if (!a || !b || a === b) continue;
          this.arc(new THREE.Vector3(a.pos.x, a.pos.y + 15, a.pos.z), new THREE.Vector3(b.pos.x, b.pos.y + 15, b.pos.z), GOODS[e.good].color === '#2b2b2e' || GOODS[e.good].color === '#141414' ? '#f5f5f5' : GOODS[e.good].color, Math.min(4, 0.8 + e.amount / 600), 6);
        }
        // Förderströme Industrie ↔ Bahnhof
        for (const st of w.stations.values()) for (const id of st.industries) {
          const ind = w.industries.get(id)!; const f = st.flows[id] ?? 0; if (Math.abs(f) < 1) continue;
          const a = new THREE.Vector3(ind.pos.x, ind.pos.y + 8, ind.pos.z), b = new THREE.Vector3(st.pos.x, st.pos.y + 8, st.pos.z);
          const [p, q] = f > 0 ? [a, b] : [b, a];
          const good = f > 0 ? Object.keys(ind.type.recipe.outputs)[0] : Object.keys(ind.type.recipe.inputs)[0];
          this.arc(p, q, '#fbbf24', 0.7, 3); void good;
        }
        // Strom
        this.energyLines();
        break;
      }
      case 'chains': {
        // Mögliche Lieferbeziehungen: Erzeuger → Verbraucher derselben Ware
        const inds = [...w.industries.values()];
        for (const a of inds) for (const g of Object.keys(a.type.recipe.outputs)) {
          if (GOODS[g].cls === 'grid') continue;
          for (const b of inds) if (b !== a && b.accepts(g)) {
            this.arc(new THREE.Vector3(a.pos.x, a.pos.y + 20, a.pos.z), new THREE.Vector3(b.pos.x, b.pos.y + 20, b.pos.z), GOODS[g].color === '#2b2b2e' ? '#cbd5e1' : GOODS[g].color, 1.2, 3);
          }
        }
        break;
      }
      case 'energy': case 'supply': this.energyLines(); break;
    }
  }

  private energyLines() {
    const w = this.world;
    for (const p of w.industries.values()) if ('electricity' in p.type.recipe.outputs) for (const t of w.towns.values()) {
      if (Math.hypot(p.pos.x - t.center.x, p.pos.z - t.center.z) > 2600) continue;
      const on = p.utilization > 0.05;
      this.arc(new THREE.Vector3(p.pos.x, p.pos.y + 40, p.pos.z), new THREE.Vector3(t.center.x, t.center.y + 20, t.center.z), on ? '#ffd84a' : '#64748b', 1.0 + t.powerSupply, on ? 5 : 0);
    }
  }

  update(dt: number) {
    if (this.mode === 'none') return;
    this.timer += dt;
    if (this.timer > 2) { this.timer = 0; this.rebuild(); }
    for (const d of this.flowDots) { d.t = (d.t + d.sp * dt) % 1; d.mesh.position.copy(d.curve.getPoint(d.t)); }
  }
}
