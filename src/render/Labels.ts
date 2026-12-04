/**
 * HTML-Beschriftungen über Städten, Bahnhöfen, Industrien und Zügen (projiziert, klickbar).
 */
import * as THREE from 'three';
import { GOODS, goodName } from '../sim/economy/Goods';
import { fmtMoney, World } from '../sim/World';
import { ViewMode } from './Overlay';

type Kind = 'town' | 'station' | 'industry' | 'train';
interface Label { el: HTMLDivElement; kind: Kind; id: number }

export class Labels {
  private labels = new Map<string, Label>();
  private timer = 0;
  onClick: (kind: Kind, id: number) => void = () => {};
  mode: ViewMode = 'none';

  constructor(private world: World, private root: HTMLElement, private trainPos: (id: number) => THREE.Vector3 | null) {}

  private get(kind: Kind, id: number): Label {
    const k = `${kind}:${id}`;
    let l = this.labels.get(k);
    if (!l) {
      const el = document.createElement('div'); el.className = `label label-${kind}`;
      el.addEventListener('click', (e) => { e.stopPropagation(); this.onClick(kind, id); });
      this.root.appendChild(el); l = { el, kind, id }; this.labels.set(k, l);
    }
    return l;
  }

  update(cam: THREE.PerspectiveCamera, w: number, h: number, dt: number) {
    this.timer -= dt;
    const refreshText = this.timer <= 0; if (refreshText) this.timer = 0.4;
    const seen = new Set<string>();
    const v = new THREE.Vector3();
    const place = (kind: Kind, id: number, pos: THREE.Vector3, maxDist: number, text: () => string) => {
      const l = this.get(kind, id); seen.add(`${kind}:${id}`);
      v.copy(pos).project(cam);
      const d = cam.position.distanceTo(pos);
      const visible = v.z < 1 && v.z > -1 && d < maxDist && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      l.el.style.display = visible ? '' : 'none';
      if (!visible) return;
      l.el.style.transform = `translate(-50%,-100%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
      if (refreshText) l.el.innerHTML = text();
    };
    const W = this.world;
    for (const t of W.towns.values()) place('town', t.id, new THREE.Vector3(t.center.x, t.center.y + 45, t.center.z), 4000, () => {
      const extra = this.mode === 'supply' || this.mode === 'energy' ? `<span class="sub">Strom ${Math.round(t.powerSupply * 100)} % · ${t.growth >= 0 ? '+' : ''}${t.growth}/Monat</span>` : '';
      return `<b>${esc(t.name)}</b> <span class="sub">${t.population.toLocaleString('de-DE')} Ew.</span>${extra}`;
    });
    for (const s of W.stations.values()) place('station', s.id, new THREE.Vector3(s.pos.x, s.pos.y + 24, s.pos.z), 2500, () => {
      const goods = Object.entries(s.storage.amounts).filter(([, a]) => a > 0.5).map(([g, a]) => `<i style="background:${GOODS[g].color}"></i>${Math.round(a)} t`).join(' ');
      const eco = this.mode === 'economy' ? `<span class="sub">Erlös Vormonat ${fmtMoney(s.lastMonth.revenue)}</span>` : '';
      return `<b>🚉 ${esc(s.name)}</b>${goods ? `<span class="sub">${goods}</span>` : ''}${eco}`;
    });
    for (const i of W.industries.values()) place('industry', i.id, new THREE.Vector3(i.pos.x, i.pos.y + 55, i.pos.z), 2500, () => {
      const st = { ok: '', no_input: ' · ⚠ Rohstoffmangel', output_full: ' · ⚠ Lager voll', no_power: ' · ⚠ kein Strom' }[i.status];
      const outs = Object.keys(i.type.recipe.outputs).map((g) => g === 'electricity' ? `⚡ ${Math.round(W.grid.lastMonthProduced || W.grid.monthProduced)} MWh/Monat` : `${goodName(g)} ${Math.round(i.output.get(g))} t`).join(' · ');
      return `<b>${esc(i.name)}</b><span class="sub">${Math.round(i.utilization * 100)} %${st} · ${outs}</span>`;
    });
    if (this.mode === 'traffic' || this.mode === 'signals' || this.mode === 'economy') for (const t of W.trains.values()) {
      const p = this.trainPos(t.id); if (!p) continue;
      place('train', t.id, p.clone().setY(p.y + 9), 2000, () => `<b>${esc(t.name)}</b><span class="sub">${Math.round(t.v * 3.6)} km/h · ${stateName(t.state)}${this.mode === 'economy' ? ' · ' + fmtMoney(t.stats.revenue) : ''}</span>`);
    }
    for (const [k, l] of this.labels) if (!seen.has(k)) { l.el.remove(); this.labels.delete(k); }
  }
}

export function stateName(s: string) {
  return ({ driving: 'fährt', waiting_signal: 'wartet (Signal)', loading: 'im Bahnhof', no_path: 'keine Route!', stopped: 'angehalten', no_orders: 'kein Fahrplan' } as Record<string, string>)[s] ?? s;
}
export function esc(s: string) { return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!)); }
