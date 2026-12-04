/**
 * Benutzeroberfläche (DOM): Kopfleiste, Werkzeuge, Detailpult, Dialoge, Meldungen, Karte.
 * Die UI liest den Simulationszustand und ruft nur öffentliche Methoden von Game/World auf.
 */
import { Game, Selection } from '../Game';
import { GOODS, goodName } from '../sim/economy/Goods';
import { INDUSTRY_TYPES } from '../sim/economy/IndustryTypes';
import { CATEGORY_NAMES, Category } from '../sim/economy/Finance';
import { LoadMode, Order, Train } from '../sim/train/Train';
import { LOCOS, vehicleDef, WAGONS } from '../sim/train/Vehicles';
import { fmtMoney, World } from '../sim/World';
import { esc, stateName } from '../render/Labels';
import { ViewMode } from '../render/Overlay';
import { ToolId, TrackTool, IndustryTool } from '../tools/Tools';
import { Minimap } from './Minimap';

const ICONS: Record<string, string> = {
  select: 'M5 3l14 8-6 2-2 6z',
  track: 'M7 2v20M17 2v20M5 5h14M5 9h14M5 13h14M5 17h14M5 21h14',
  station: 'M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6',
  signal: 'M12 22v-8M8 2h8v12H8zM12 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 11m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
  bulldoze: 'M3 17h12l3-6h3M5 21a2 2 0 100-4 2 2 0 000 4zm9 0a2 2 0 100-4 2 2 0 000 4zM6 13V7h6l2 6',
  industry: 'M2 21V11l6 4V11l6 4V5h4v16zM6 18h2M11 18h2',
  train: 'M6 3h12a2 2 0 012 2v10a3 3 0 01-3 3H7a3 3 0 01-3-3V5a2 2 0 012-2zM4 11h16M8 21l2-3M16 21l-2-3M8 14h.01M16 14h.01',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  money: 'M12 2v20M17 6H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6',
  goal: 'M4 22V4M4 4h13l-2 4 2 4H4',
  map: 'M9 3L3 6v15l6-3 6 3 6-3V3l-6 3zM9 3v15M15 6v15',
};
const icon = (k: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[k]}"/></svg>`;

export class UI {
  root: HTMLElement;
  private top!: HTMLElement; private panel!: HTMLElement; private hintEl!: HTMLElement; private msgs!: HTMLElement; private toolsEl!: HTMLElement; private goalsEl!: HTMLElement;
  private panelKind: 'sel' | 'trains' | 'stations' | 'finance' | 'industries' | null = null;
  private refreshT = 0;
  minimap!: Minimap;

  constructor(public game: Game, private actions: { save: () => void; load: () => void; menu: () => void }) {
    this.root = document.getElementById('ui')!;
    this.root.innerHTML = '';
    this.build();
    game.onHint = (t, k) => { this.hintEl.textContent = t; this.hintEl.className = `ui pult ${k === 'bad' ? 'bad' : ''}`; };
    game.onSelect = (s) => this.showSelection(s);
    game.onFrame = () => this.tick();
    game.world.bus.on('message', () => this.renderMsgs());
    this.renderMsgs();
  }
  private get w(): World { return this.game.world; }

  private build() {
    const r = this.root;
    r.innerHTML = `
    <div id="top" class="ui pult">
      <div class="logo">RAILWAY &amp; LOGISTICS TYCOON</div>
      <div class="money" id="money"></div>
      <div class="stat" id="profit"></div>
      <div class="stat" id="date"></div>
      <div class="seg" id="speed">
        <button data-s="0" title="Pause (Leertaste)">❚❚</button><button data-s="1">1×</button><button data-s="2">2×</button><button data-s="4">4×</button><button data-s="8">8×</button><button data-s="16">16×</button>
      </div>
      <select id="weather" title="Wetter"><option value="auto">Wetter: automatisch</option><option value="clear">Klar</option><option value="cloudy">Bewölkt</option><option value="rain">Regen</option><option value="snow">Schnee</option><option value="fog">Nebel</option></select>
      <select id="view" title="Informationsansicht">
        <option value="none">Ansicht: Normal</option><option value="tracks">1 · Gleisnetz (Geschwindigkeit)</option><option value="traffic">2 · Zugverkehr (Fahrstraßen)</option>
        <option value="flows">3 · Warenströme</option><option value="chains">4 · Produktionsketten</option><option value="economy">5 · Wirtschaft</option>
        <option value="supply">6 · Stadtversorgung</option><option value="energy">7 · Energieversorgung</option><option value="signals">8 · Signalübersicht</option>
      </select>
      <div class="spacer"></div>
      <div class="seg" id="cammodes"><button data-c="orbit" title="Übersichtskamera">Übersicht</button><button data-c="free" title="Freie First-Person-Kamera (WASD + rechte Maustaste)">Frei</button></div>
      <button id="bSave">Speichern</button><button id="bLoad">Laden</button><button id="bMenu">Menü</button>
    </div>
    <div id="tools" class="ui pult"></div>
    <div id="hint" class="ui pult"></div>
    <div id="panel" class="ui pult"></div>
    <div id="msgs" class="ui pult"></div>
    <div id="goals" class="ui pult" style="display:none"></div>`;
    this.top = r.querySelector('#top')!; this.panel = r.querySelector('#panel')!; this.hintEl = r.querySelector('#hint')!; this.msgs = r.querySelector('#msgs')!; this.toolsEl = r.querySelector('#tools')!; this.goalsEl = r.querySelector('#goals')!;
    this.minimap = new Minimap(this.game, r);
    // Werkzeuge
    const tools: [ToolId | string, string, string][] = [
      ['select', 'Auswahl', 'select'], ['track', 'Gleis', 'track'], ['station', 'Bahnhof', 'station'], ['signal', 'Signal', 'signal'], ['bulldoze', 'Abriss', 'bulldoze'], ['industry', 'Industrie', 'industry'],
      ['|', '', ''], ['buy', 'Zug kaufen', 'train'], ['trains', 'Züge', 'list'], ['stations', 'Bahnhöfe', 'station'], ['industries', 'Betriebe', 'industry'], ['finance', 'Finanzen', 'money'], ['goals', 'Ziele', 'goal'], ['map', 'Karte', 'map'],
    ];
    const primary = ['select', 'track', 'station', 'signal', 'bulldoze', 'industry', 'buy'];
    this.toolsEl.innerHTML = tools.map(([id, label, ic]) => id === '|' ? '<div class="sep"></div>' : `<button data-t="${id}" title="${label}" class="${primary.includes(id) ? '' : 'sec'}">${icon(ic)}<span>${label}</span></button>`).join('');
    this.toolsEl.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button'); if (!b) return;
      const t = b.dataset.t!;
      if (['select', 'track', 'station', 'signal', 'bulldoze', 'industry'].includes(t)) {
        this.game.setTool(t as ToolId);
        if (t === 'track') this.trackOptions();
        else if (t === 'industry') this.industryOptions();
        else if (this.panelKind === null || this.panel.dataset.opts) { this.panel.innerHTML = ''; delete this.panel.dataset.opts; }
      }
      if (t === 'buy') this.buyDialog();
      if (t === 'trains') this.open('trains');
      if (t === 'stations') this.open('stations');
      if (t === 'industries') this.open('industries');
      if (t === 'finance') this.open('finance');
      if (t === 'goals') this.goalsEl.style.display = this.goalsEl.style.display === 'none' ? '' : 'none';
      if (t === 'map') this.minimap.toggleBig();
      this.syncTools();
    });
    this.top.querySelector('#speed')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button'); if (!b) return;
      const s = Number(b.dataset.s); if (s === 0) this.game.paused = !this.game.paused; else { this.game.speed = s; this.game.paused = false; }
    });
    (this.top.querySelector('#weather') as HTMLSelectElement).addEventListener('change', (e) => this.game.setWeather((e.target as HTMLSelectElement).value as any));
    (this.top.querySelector('#view') as HTMLSelectElement).addEventListener('change', (e) => this.game.setView((e.target as HTMLSelectElement).value as ViewMode));
    this.top.querySelector('#cammodes')!.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (b) this.game.cam.setMode(b.dataset.c as any); });
    this.top.querySelector('#bSave')!.addEventListener('click', this.actions.save);
    this.top.querySelector('#bLoad')!.addEventListener('click', this.actions.load);
    this.top.querySelector('#bMenu')!.addEventListener('click', this.actions.menu);
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
      const map: Record<string, ViewMode> = { F1: 'tracks', F2: 'traffic', F3: 'flows', F4: 'chains', F5: 'economy', F6: 'supply', F7: 'energy', F8: 'signals' };
      if (map[e.key]) { e.preventDefault(); const v = this.game.overlay.mode === map[e.key] ? 'none' : map[e.key]; this.game.setView(v); (this.top.querySelector('#view') as HTMLSelectElement).value = v; }
      if (e.key.toLowerCase() === 'm' && !e.ctrlKey) this.minimap.toggleBig();
      if (e.key.toLowerCase() === 'b' && this.game.tool.id === 'select') this.game.setTool('track');
    });
    this.panel.addEventListener('click', (e) => { if ((e.target as HTMLElement).classList.contains('close')) this.closePanel(); });
  }

  private syncTools() { this.toolsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === this.game.tool.id)); }
  closePanel() { this.panel.innerHTML = ''; this.panelKind = null; this.game.selection = null; delete this.panel.dataset.opts; }

  private trackOptions() {
    const t = this.game.tools.track as TrackTool;
    this.panelKind = null; this.panel.dataset.opts = '1';
    this.panel.innerHTML = `<button class="close">✕</button><h2>Gleisbau</h2><div class="sub">Klicke Start und Ziel. Weichen entstehen, wenn du an einem bestehenden Gleis ansetzt. Kurvenradius ≥ 70 m, Steigung ≤ 4 %. Brücken und Tunnel werden automatisch erzeugt.</div>
    <h3>Gleistyp</h3><div class="row" id="specs">
      <button data-s="standard">Normalspur<br><small>120 km/h · 320 €/m</small></button>
      <button data-s="electric">Elektrifiziert<br><small>160 km/h · 470 €/m</small></button>
      <button data-s="highspeed">Schnellfahrstrecke<br><small>300 km/h · 950 €/m</small></button></div>
    <h3>Tipps</h3><div class="sub">· Bild↑/↓ oder [ ]: Endhöhe anheben/absenken (Brücke/Tunnel)<br>· Rechtsklick: Bauzug beenden<br>· Doppelgleis: zweites Gleis parallel verlegen und mit Weichen verbinden<br>· Signale teilen die Strecke in Blöcke – nur dann können mehrere Züge gleichzeitig fahren.</div>`;
    const sync = () => this.panel.querySelectorAll<HTMLButtonElement>('#specs button').forEach((b) => b.classList.toggle('on', b.dataset.s === t.specName));
    this.panel.querySelector('#specs')!.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (b) { t.setSpec(b.dataset.s as any); sync(); } });
    sync();
  }
  private industryOptions() {
    const tool = this.game.tools.industry as IndustryTool;
    this.panelKind = null; this.panel.dataset.opts = '1';
    const fmt = (r: Record<string, number>) => Object.entries(r).map(([g, a]) => `${a} ${goodName(g)}`).join(' + ') || '—';
    this.panel.innerHTML = `<button class="close">✕</button><h2>Industrie errichten</h2><div class="sub">Produktionsketten wie Kohle → Strom, Erz + Kohle → Stahl → Maschinen, Holz → Bretter.</div><div class="cards" id="itypes" style="margin-top:10px">${Object.values(INDUSTRY_TYPES).map((t) => `<button data-i="${t.id}"><b>${t.name}</b>${fmt(t.recipe.inputs)} → ${fmt(t.recipe.outputs)}<br><span class="sub">${fmtMoney(t.buildCost)}</span></button>`).join('')}</div>`;
    const sync = () => this.panel.querySelectorAll<HTMLButtonElement>('#itypes button').forEach((b) => b.classList.toggle('on', b.dataset.i === tool.typeId));
    this.panel.querySelector('#itypes')!.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (b) { tool.typeId = b.dataset.i!; sync(); } });
    sync();
  }

  open(kind: 'trains' | 'stations' | 'finance' | 'industries') { this.panelKind = kind; delete this.panel.dataset.opts; this.renderPanel(true); }
  showSelection(s: Selection) {
    if (!s) { if (this.panelKind === 'sel') this.closePanel(); return; }
    this.panelKind = 'sel'; delete this.panel.dataset.opts; this.renderPanel(true);
  }

  private tick() {
    const w = this.w;
    (this.top.querySelector('#money') as HTMLElement).innerHTML = `${w.finance.unlimited ? '∞' : fmtMoney(w.finance.money)}${w.finance.loan > 0 ? ` <span class="stat">Kredit ${fmtMoney(w.finance.loan)}</span>` : ''}`;
    const cur = w.finance.current; const last = w.finance.months[w.finance.months.length - 1];
    const p = w.finance.profit(cur);
    (this.top.querySelector('#profit') as HTMLElement).innerHTML = `Monat: <b class="${p >= 0 ? 'pos' : 'neg'}">${fmtMoney(p)}</b>${last ? ` · Vormonat <b class="${w.finance.profit(last) >= 0 ? 'pos' : 'neg'}">${fmtMoney(w.finance.profit(last))}</b>` : ''}`;
    const tod = this.game.r.timeOfDay; const hh = Math.floor(tod * 24), mm = Math.floor((tod * 24 - hh) * 60);
    (this.top.querySelector('#date') as HTMLElement).innerHTML = `<b>${w.dateString()}</b> · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} Uhr`;
    this.top.querySelectorAll<HTMLButtonElement>('#speed button').forEach((b) => b.classList.toggle('on', b.dataset.s === '0' ? this.game.paused : !this.game.paused && Number(b.dataset.s) === this.game.speed));
    this.top.querySelectorAll<HTMLButtonElement>('#cammodes button').forEach((b) => b.classList.toggle('on', b.dataset.c === this.game.cam.mode));
    this.syncTools();
    this.refreshT -= 1 / 60;
    if (this.refreshT <= 0) { this.refreshT = 0.5; if (this.panelKind) this.renderPanel(false); this.renderGoals(); this.minimap.draw(); }
  }

  private renderGoals() {
    const g = this.game.goals; if (!g) { this.goalsEl.style.display = 'none'; return; }
    this.goalsEl.innerHTML = `<h3>Kampagnenziele</h3>${g.list.map((x) => { const p = x.check(this.w); return `<div class="g ${x.done ? 'done' : ''}">${x.done ? '✔' : '○'} ${esc(x.text)}<div class="bar" style="margin-top:3px"><div style="width:${Math.round(p * 100)}%;background:${x.done ? 'var(--grn)' : 'var(--yel)'}"></div></div></div>`; }).join('')}`;
  }

  private renderMsgs() {
    const list = this.w.messages.slice(-7).reverse();
    this.msgs.innerHTML = list.map((m) => `<div class="${m.kind}" data-t="${m.ref?.train ?? ''}" data-s="${m.ref?.station ?? ''}"><span class="t">${esc(m.date)}</span>${esc(m.text)}</div>`).join('');
    this.msgs.querySelectorAll('div').forEach((d) => d.addEventListener('click', () => {
      const t = (d as HTMLElement).dataset.t, s = (d as HTMLElement).dataset.s;
      if (t) this.game.select({ kind: 'train', id: Number(t) }); else if (s) { const st = this.w.stations.get(Number(s)); if (st) { this.game.focus(st.pos); this.game.select({ kind: 'station', id: st.id }); } }
    }));
  }

  // ======================================================== Panels
  private renderPanel(full: boolean) {
    // Formulare nicht während der Bearbeitung überschreiben
    if (!full && this.panel.contains(document.activeElement) && ['SELECT', 'INPUT'].includes(document.activeElement!.tagName)) return;
    const s = this.game.selection;
    const scroll = this.panel.scrollTop;
    let html = '';
    if (this.panelKind === 'sel' && s) {
      if (s.kind === 'train') html = this.trainHtml(s.id);
      else if (s.kind === 'station') html = this.stationHtml(s.id);
      else if (s.kind === 'industry') html = this.industryHtml(s.id);
      else if (s.kind === 'town') html = this.townHtml(s.id);
    } else if (this.panelKind === 'trains') html = this.trainsHtml();
    else if (this.panelKind === 'stations') html = this.stationsHtml();
    else if (this.panelKind === 'industries') html = this.industriesHtml();
    else if (this.panelKind === 'finance') html = this.financeHtml();
    if (!html) { this.closePanel(); return; }
    this.panel.innerHTML = `<button class="close">✕</button>` + html;
    this.panel.scrollTop = scroll;
    this.bindPanel();
  }

  private trainHtml(id: number): string {
    const t = this.w.trains.get(id); if (!t) return '';
    const sys = this.w.trainSys;
    const loco = vehicleDef(t.vehicles[0].def);
    const cap = sys.capacity(t), load = sys.load(t);
    const ord = t.orders.map((o, i) => this.orderRow(o, i, t)).join('');
    const kw = sys.locos(t).reduce((a, l) => a + l.power, 0);
    return `<h2>${esc(t.name)}</h2><div class="sub">${esc(loco.name)} · ${t.vehicles.length - 1} Wagen · ${Math.round(sys.length(t))} m · ${Math.round(sys.massT(t))} t</div>
      <div class="row" style="margin-top:8px"><button data-a="follow">Verfolgen</button><button data-a="cab">Führerstand</button><button data-a="cine">Kamerafahrt</button></div>
      <h3>Betrieb</h3><div class="kv">
        <span>Zustand</span><span>${stateName(t.state)}${t.activity !== 'idle' ? ` (${t.activity === 'loading' ? 'belädt' : 'entlädt'})` : ''}</span>
        <span>Geschwindigkeit</span><span>${Math.round(t.v * 3.6)} / ${Math.round(sys.maxSpeed(t) * 3.6)} km/h</span>
        <span>Leistung / Zugkraft</span><span>${kw.toLocaleString('de-DE')} kW / ${sys.locos(t).reduce((a, l) => a + l.tractiveEffort, 0)} kN</span>
        <span>Ladung</span><span>${Math.round(load)} / ${cap} t</span>
        <span>Fahrten / befördert</span><span>${t.stats.trips} / ${Math.round(t.stats.tons).toLocaleString('de-DE')} t</span>
        <span>Erlöse gesamt</span><span class="pos">${fmtMoney(t.stats.revenue)}</span>
        <span>Laufleistung</span><span>${(t.odometer / 1000).toFixed(1)} km</span>
        <span>Wartung / Jahr</span><span>${fmtMoney(t.vehicles.reduce((a, v) => a + vehicleDef(v.def).maintenance, 0))}</span>
      </div>
      <div class="wagons">${t.vehicles.map((v) => { const d = vehicleDef(v.def); if (d.kind === 'loco') return '<div class="loco" title="Lok"></div>'; const f = v.cargo.amount / d.capacity; return `<div title="${v.cargo.good ? goodName(v.cargo.good) : 'leer'} ${Math.round(v.cargo.amount)} t"><b style="height:${f * 100}%;background:${v.cargo.good ? GOODS[v.cargo.good].color : '#555'};${v.cargo.good === 'coal' ? 'outline:1px solid #888' : ''}"></b></div>`; }).join('')}</div>
      <h3>Fahrplan</h3>${ord || '<div class="sub">Noch keine Aufträge.</div>'}
      <div class="row"><button data-a="addorder">+ Halt</button><button data-a="auto" title="Automatische Logistik: beste Lieferbeziehung für diese Wagen suchen">Auto-Route</button></div>
      <div class="row" style="margin-top:10px"><button data-a="halt">${t.halted ? 'Weiterfahren' : 'Anhalten'}</button><button data-a="reverse">Wenden</button><button class="danger" data-a="sell">Verkaufen</button></div>`;
  }
  private orderRow(o: Order, i: number, t: Train) {
    const stOpts = [...this.w.stations.values()].map((s) => `<option value="${s.id}" ${s.id === o.station ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
    const loadOpts = ([['none', 'nicht laden'], ['any', 'laden (verfügbar)'], ['full', 'voll laden']] as [LoadMode, string][]).map(([v, l]) => `<option value="${v}" ${o.load === v ? 'selected' : ''}>${l}</option>`).join('');
    const goods = Object.keys(GOODS).filter((g) => GOODS[g].cls !== 'grid' && GOODS[g].cls !== 'passenger');
    const gOpts = `<option value="">alle Waren</option>` + goods.map((g) => `<option value="${g}" ${o.good === g ? 'selected' : ''}>${goodName(g)}</option>`).join('');
    return `<div class="order ${i === t.orderIdx ? 'cur' : ''}"><b>${i + 1}</b><div>
      <select data-o="${i}" data-f="station">${stOpts}</select>
      <div class="row"><select data-o="${i}" data-f="load">${loadOpts}</select><select data-o="${i}" data-f="good">${gOpts}</select></div>
      <label class="sub"><input type="checkbox" data-o="${i}" data-f="unload" ${o.unload ? 'checked' : ''}> entladen</label>
      <label class="sub" style="margin-left:8px">Halt min. <input type="number" min="0" max="600" style="width:64px;min-height:26px;padding:2px 4px" data-o="${i}" data-f="wait" value="${o.wait}"> s</label>
      </div><button data-del="${i}" title="Halt entfernen">✕</button></div>`;
  }

  private stationHtml(id: number): string {
    const s = this.w.stations.get(id); if (!s) return '';
    const goods = Object.keys(s.storage.capacity);
    const rows = goods.map((g) => { const a = s.storage.get(g), c = s.storage.cap(g); const acc = s.acceptsVia(g, this.w.industries); return `<div class="row"><span style="width:90px">${goodName(g)}</span><div class="bar"><div style="width:${(a / c) * 100}%;background:${GOODS[g].color === '#2b2b2e' ? '#777' : GOODS[g].color}"></div></div><span style="width:80px;text-align:right">${Math.round(a)} t</span></div><div class="sub" style="margin:-2px 0 4px">${acc ? 'wird angenommen (Endabnehmer)' : 'Versand'} · Mindestbestand <input type="number" min="0" step="50" style="width:70px;min-height:24px;padding:1px 4px" data-min="${g}" value="${s.minStock[g] ?? 0}"> t</div>`; }).join('');
    const inds = s.industries.map((i) => { const ind = this.w.industries.get(i)!; const f = s.flows[i] ?? 0; return `<div class="row"><a href="#" data-ind="${i}">${esc(ind.name)}</a><span class="sub">${f > 1 ? `→ Bahnhof ${Math.round(f)} t/Tag` : f < -1 ? `← Industrie ${Math.round(-f)} t/Tag` : 'kein Förderstrom'}</span></div>`; }).join('');
    const trains = [...this.w.trains.values()].filter((t) => t.orders.some((o) => o.station === id));
    return `<h2>${esc(s.name)}</h2><div class="sub">Güterbahnhof · ${s.tracks} Gleise · ${s.platformLength} m Nutzlänge</div>
      <h3>Lager</h3>${rows || '<div class="sub">Keine Industrie im Einzugsbereich (320 m). Baue den Bahnhof näher an eine Industrie.</div>'}
      <h3>Angeschlossene Betriebe</h3>${inds || '<div class="sub">—</div>'}
      <h3>Statistik</h3><div class="kv"><span>Verladen (Monat)</span><span>${Math.round(s.month.loaded)} t</span><span>Entladen (Monat)</span><span>${Math.round(s.month.unloaded)} t</span><span>Erlöse (Monat)</span><span class="pos">${fmtMoney(s.month.revenue)}</span><span>Vormonat</span><span>${fmtMoney(s.lastMonth.revenue)}</span><span>Bedienende Züge</span><span>${trains.length}</span></div>
      <div class="row" style="margin-top:10px"><button data-a="buyhere">Zug hier kaufen</button><button data-a="focus">Hinfliegen</button></div>`;
  }
  private industryHtml(id: number): string {
    const i = this.w.industries.get(id); if (!i) return '';
    const t = i.type;
    const stock = (store: typeof i.input, rec: Record<string, number>, dir: string) => Object.keys(rec).map((g) => {
      if (g === 'electricity') return `<div class="row"><span style="width:90px">Strom</span><span class="sub">Einspeisung ins Netz: ${Math.round(this.w.grid.lastMonthProduced || this.w.grid.monthProduced)} MWh/Monat</span></div>`;
      const a = store.get(g), c = store.cap(g);
      return `<div class="row"><span style="width:90px">${dir} ${goodName(g)}</span><div class="bar"><div style="width:${(a / c) * 100}%;background:${GOODS[g].color === '#2b2b2e' ? '#777' : GOODS[g].color}"></div></div><span style="width:70px;text-align:right">${Math.round(a)} t</span></div>`;
    }).join('');
    const fmt = (r: Record<string, number>) => Object.entries(r).map(([g, a]) => `${a} ${GOODS[g].unit} ${goodName(g)}`).join(' + ') || 'Rohstoffgewinnung';
    const stat = { ok: 'läuft', no_input: 'Rohstoffmangel – Produktion gedrosselt', output_full: 'Lager voll – Abtransport fehlt', no_power: 'kein Strom' }[i.status];
    const prod = Object.entries(i.lastMonth.produced).map(([g, a]) => `${Math.round(a)} ${GOODS[g].unit} ${goodName(g)}`).join(', ') || '—';
    const stations = [...this.w.stations.values()].filter((s) => s.industries.includes(id));
    return `<h2>${esc(i.name)}</h2><div class="sub">${t.name} · ${t.workers} Beschäftigte</div>
      <h3>Produktion</h3><div class="sub">${fmt(t.recipe.inputs)} → ${fmt(t.recipe.outputs)} · ${(t.cyclesPerDay * i.level).toFixed(1)} Zyklen/Tag</div>
      <div class="row"><span style="width:90px">Auslastung</span><div class="bar"><div style="width:${i.utilization * 100}%;background:${i.utilization > 0.6 ? 'var(--grn)' : i.utilization > 0.2 ? 'var(--yel)' : 'var(--red)'}"></div></div><span style="width:70px;text-align:right">${Math.round(i.utilization * 100)} %</span></div>
      <div class="sub">Status: ${stat} · Produktionsstufe ${Math.round(i.level * 100)} %</div>
      <h3>Lager</h3>${stock(i.input, t.recipe.inputs, '⬇')}${stock(i.output, t.recipe.outputs, '⬆')}
      <h3>Vormonat</h3><div class="sub">Produziert: ${prod} · Abtransportiert: ${Math.round(i.lastMonth.shipped)} t</div>
      <h3>Bahnanschluss</h3>${stations.map((s) => `<div><a href="#" data-st="${s.id}">${esc(s.name)}</a></div>`).join('') || '<div class="sub">Kein Bahnhof im Umkreis von 320 m. Baue einen Güterbahnhof in der Nähe.</div>'}`;
  }
  private townHtml(id: number): string {
    const t = this.w.towns.get(id); if (!t) return '';
    return `<h2>${esc(t.name)}</h2><div class="sub">${t.population.toLocaleString('de-DE')} Einwohner · ${t.buildings.length} Gebäude</div>
      <h3>Versorgung</h3><div class="row"><span style="width:90px">Strom</span><div class="bar"><div style="width:${t.powerSupply * 100}%;background:var(--yel)"></div></div><span style="width:50px;text-align:right">${Math.round(t.powerSupply * 100)} %</span></div>
      <div class="kv"><span>Strombedarf</span><span>${t.powerDemand.toFixed(1)} MWh/Tag</span><span>Wachstum</span><span class="${t.growth >= 0 ? 'pos' : 'neg'}">${t.growth >= 0 ? '+' : ''}${t.growth} Ew./Monat</span></div>
      <div class="sub" style="margin-top:8px">Städte wachsen, wenn sie zuverlässig mit Strom versorgt werden. Fällt das Kraftwerk mangels Kohle aus, schrumpft die Stadt.</div>`;
  }
  private trainsHtml(): string {
    const rows = [...this.w.trains.values()].map((t) => `<tr data-tr="${t.id}" style="cursor:pointer"><td>${esc(t.name)}</td><td>${stateName(t.state)}</td><td class="n">${Math.round(t.v * 3.6)} km/h</td><td class="n">${Math.round(this.w.trainSys.load(t))} t</td><td class="n pos">${fmtMoney(t.stats.revenue)}</td></tr>`).join('');
    return `<h2>Züge</h2><table><tr><th>Name</th><th>Zustand</th><th class="n">v</th><th class="n">Ladung</th><th class="n">Erlöse</th></tr>${rows}</table><div class="row" style="margin-top:10px"><button data-a="buy">Zug kaufen</button></div>`;
  }
  private stationsHtml(): string {
    const rows = [...this.w.stations.values()].map((s) => `<tr data-stl="${s.id}" style="cursor:pointer"><td>${esc(s.name)}</td><td class="n">${Math.round(s.storage.total())} t</td><td class="n pos">${fmtMoney(s.lastMonth.revenue || s.month.revenue)}</td></tr>`).join('');
    return `<h2>Bahnhöfe</h2><table><tr><th>Name</th><th class="n">Lager</th><th class="n">Erlöse</th></tr>${rows}</table>`;
  }
  private industriesHtml(): string {
    const rows = [...this.w.industries.values()].map((i) => `<tr data-inl="${i.id}" style="cursor:pointer"><td>${esc(i.name)}</td><td class="n">${Math.round(i.utilization * 100)} %</td><td>${i.status === 'ok' ? '<span class="pos">läuft</span>' : i.status === 'no_input' ? '<span class="neg">Mangel</span>' : '<span class="neg">Lager voll</span>'}</td></tr>`).join('');
    return `<h2>Betriebe</h2><table><tr><th>Name</th><th class="n">Auslastung</th><th>Status</th></tr>${rows}</table>`;
  }
  private financeHtml(): string {
    const f = this.w.finance;
    const months = [...f.months.slice(-3), f.current];
    const cats = Object.keys(CATEGORY_NAMES) as Category[];
    const head = months.map((m) => `<th class="n">${m.key.slice(5)}/${m.key.slice(2, 4)}</th>`).join('');
    const rows = cats.filter((c) => months.some((m) => m.cat[c])).map((c) => `<tr><td>${CATEGORY_NAMES[c]}</td>${months.map((m) => { const v = m.cat[c] ?? 0; return `<td class="n ${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${v ? fmtMoney(v) : '–'}</td>`; }).join('')}</tr>`).join('');
    const total = `<tr><th>Gewinn/Verlust</th>${months.map((m) => { const v = f.profit(m); return `<th class="n ${v >= 0 ? 'pos' : 'neg'}">${fmtMoney(v)}</th>`; }).join('')}</tr>`;
    const byTrain = Object.entries(f.current.byTrain).map(([id, v]) => `<tr><td>${esc(this.w.trains.get(Number(id))?.name ?? 'verkauft')}</td><td class="n ${v >= 0 ? 'pos' : 'neg'}">${fmtMoney(v)}</td></tr>`).join('');
    const byGood = Object.entries(f.current.byGood).map(([g, v]) => `<tr><td>${goodName(g)}</td><td class="n pos">${fmtMoney(v)}</td></tr>`).join('');
    const day = this.w.time - 12; const daily = f.recentIncome.filter((x) => x.t > day).reduce((a, x) => a + x.v, 0);
    return `<h2>Finanzen</h2>
      <div class="kv"><span>Kontostand</span><span>${f.unlimited ? 'unbegrenzt (Sandbox)' : fmtMoney(f.money)}</span><span>Kredit</span><span>${fmtMoney(f.loan)} / ${fmtMoney(f.maxLoan)} (${(f.interestRate * 100).toFixed(0)} % p. a.)</span><span>Tagesumsatz</span><span class="pos">${fmtMoney(daily)}</span><span>Firmenwert (netto)</span><span>${fmtMoney(f.money - f.loan)}</span></div>
      <div class="row" style="margin-top:8px"><button data-a="loan">+500.000 € Kredit</button><button data-a="repay">500.000 € tilgen</button></div>
      <h3>Bilanz nach Monat</h3><table><tr><th></th>${head}</tr>${rows}${total}</table>
      <h3>Ergebnis je Zug (Monat)</h3><table>${byTrain || '<tr><td class="sub">–</td></tr>'}</table>
      <h3>Erlöse je Ware (Monat)</h3><table>${byGood || '<tr><td class="sub">–</td></tr>'}</table>`;
  }

  private bindPanel() {
    const p = this.panel, s = this.game.selection;
    p.querySelectorAll<HTMLElement>('[data-a]').forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault();
      const a = b.dataset.a!;
      const t = s?.kind === 'train' ? this.w.trains.get(s.id) : undefined;
      if (a === 'follow' && t) this.game.followTrain(t.id, 'follow');
      if (a === 'cab' && t) this.game.followTrain(t.id, 'cab');
      if (a === 'cine' && t) this.game.followTrain(t.id, 'cinematic');
      if (a === 'halt' && t) t.halted = !t.halted;
      if (a === 'reverse' && t && t.v < 0.2 && t.resEnd === t.cur) { this.w.trainSys.reverse(t); t.state = 'driving'; }
      if (a === 'sell' && t) { if (b.dataset.confirm) { this.w.sellTrain(t.id); this.closePanel(); return; } b.dataset.confirm = '1'; b.textContent = 'Wirklich verkaufen?'; return; }
      if (a === 'addorder' && t) { const st = [...this.w.stations.values()][0]; if (st) t.orders.push({ station: st.id, unload: true, load: 'any', wait: 0 }); if (t.state === 'no_orders') { t.goalIdx = -1; t.state = 'driving'; } }
      if (a === 'auto' && t) this.autoRoute(t);
      if (a === 'buy') this.buyDialog();
      if (a === 'buyhere' && s) this.buyDialog(s.id);
      if (a === 'focus' && s?.kind === 'station') { const st = this.w.stations.get(s.id); if (st) this.game.focus(st.pos); }
      if (a === 'loan') this.w.finance.takeLoan(500_000);
      if (a === 'repay') this.w.finance.repay(500_000);
      this.renderPanel(true);
    }));
    p.querySelectorAll<HTMLElement>('[data-o]').forEach((el) => el.addEventListener('change', () => {
      const t = s?.kind === 'train' ? this.w.trains.get(s.id) : undefined; if (!t) return;
      const o = t.orders[Number(el.dataset.o)]; const f = el.dataset.f!;
      const v = (el as HTMLInputElement).type === 'checkbox' ? (el as HTMLInputElement).checked : (el as HTMLInputElement).value;
      if (f === 'station') { o.station = Number(v); if (Number(el.dataset.o) === t.orderIdx && t.state !== 'loading') { t.track = t.track.slice(0, t.resEnd + 1); t.goalIdx = -1; } }
      if (f === 'load') o.load = v as LoadMode;
      if (f === 'good') o.good = (v as string) || undefined;
      if (f === 'unload') o.unload = v as boolean;
      if (f === 'wait') o.wait = Math.max(0, Number(v) || 0);
      this.renderPanel(true);
    }));
    p.querySelectorAll<HTMLElement>('[data-del]').forEach((b) => b.addEventListener('click', () => {
      const t = s?.kind === 'train' ? this.w.trains.get(s.id) : undefined; if (!t) return;
      const i = Number(b.dataset.del); t.orders.splice(i, 1);
      if (t.orderIdx >= t.orders.length) t.orderIdx = 0;
      if (t.state !== 'loading') { t.track = t.track.slice(0, t.resEnd + 1); t.goalIdx = -1; }
      this.renderPanel(true);
    }));
    p.querySelectorAll<HTMLInputElement>('[data-min]').forEach((el) => el.addEventListener('change', () => { const st = s && this.w.stations.get(s.id); if (st) st.minStock[el.dataset.min!] = Math.max(0, Number(el.value) || 0); }));
    p.querySelectorAll<HTMLElement>('[data-ind]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); this.game.select({ kind: 'industry', id: Number(a.dataset.ind) }); }));
    p.querySelectorAll<HTMLElement>('[data-st]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); this.game.select({ kind: 'station', id: Number(a.dataset.st) }); }));
    p.querySelectorAll<HTMLElement>('[data-tr]').forEach((r) => r.addEventListener('click', () => { const id = Number(r.dataset.tr); this.game.select({ kind: 'train', id }); this.game.followTrain(id, 'follow'); }));
    p.querySelectorAll<HTMLElement>('[data-stl]').forEach((r) => r.addEventListener('click', () => { const st = this.w.stations.get(Number(r.dataset.stl))!; this.game.focus(st.pos); this.game.select({ kind: 'station', id: st.id }); }));
    p.querySelectorAll<HTMLElement>('[data-inl]').forEach((r) => r.addEventListener('click', () => { const i = this.w.industries.get(Number(r.dataset.inl))!; this.game.focus(i.pos, 400); this.game.select({ kind: 'industry', id: i.id }); }));
  }

  /** Automatische Logistik: sucht für die Wagenklassen des Zuges die lukrativste Verbindung Erzeuger → Abnehmer. */
  autoRoute(t: Train): boolean {
    const classes = new Set(t.vehicles.map((v) => vehicleDef(v.def)).filter((d) => d.kind === 'wagon').map((d) => (d as any).cls));
    const best = this.bestRoute(classes, t.vehicles.length > 0 ? this.w.trainSys.capacity(t) : 300);
    if (!best) { this.w.message(`${t.name}: Keine passende Lieferbeziehung gefunden.`, 'warn'); return false; }
    t.orders = [{ station: best.from, unload: false, load: 'full', good: best.good, wait: 0 }, { station: best.to, unload: true, load: 'none', wait: 0 }];
    t.orderIdx = 0; if (t.state !== 'loading') { t.track = t.track.slice(0, t.resEnd + 1); t.goalIdx = -1; t.state = 'driving'; }
    this.w.message(`${t.name}: Auto-Route ${goodName(best.good)} ${this.w.stations.get(best.from)!.name} → ${this.w.stations.get(best.to)!.name}`, 'good', { train: t.id });
    return true;
  }
  bestRoute(classes: Set<string>, cap: number): { from: number; to: number; good: string } | null {
    let best: { from: number; to: number; good: string; score: number } | null = null;
    const sts = [...this.w.stations.values()];
    for (const a of sts) for (const id of a.industries) {
      const ind = this.w.industries.get(id)!;
      for (const g of Object.keys(ind.type.recipe.outputs)) {
        if (!classes.has(GOODS[g].cls)) continue;
        for (const b of sts) {
          if (b === a || !b.acceptsVia(g, this.w.industries)) continue;
          // Bereits bediente Relationen abwerten
          const served = [...this.w.trains.values()].filter((t) => t.orders[0]?.station === a.id && t.orders.some((o) => o.station === b.id)).length;
          const km = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) / 1000;
          const supply = ind.type.cyclesPerDay * ind.level * (ind.type.recipe.outputs[g] ?? 0) + a.storage.get(g) / 10;
          const score = (GOODS[g].baseRate + GOODS[g].perKm * km) * Math.min(cap, supply * 10) / (1 + served * 1.5);
          if (!best || score > best.score) best = { from: a.id, to: b.id, good: g, score };
        }
      }
    }
    return best;
  }

  // ======================================================== Zugkauf
  buyDialog(stationId?: number) {
    const sts = [...this.w.stations.values()];
    if (!sts.length) { this.w.message('Baue zuerst einen Bahnhof.', 'warn'); return; }
    const d = document.createElement('div'); d.className = 'dialog';
    let loco = 'diesel_dl2000', wagon = 'hopper', count = 6, st = stationId ?? sts[0].id, auto = true;
    const render = () => {
      const ld = LOCOS[loco], wd = WAGONS[wagon];
      const cost = ld.price + wd.price * count;
      const mass = ld.mass + count * (wd.mass + wd.capacity);
      const vmax = Math.min(ld.maxSpeed, wd.maxSpeed) * 3.6;
      // Anfahrbeschleunigung (vereinfachte Abschätzung)
      const acc = (Math.min(ld.tractiveEffort * 1000, ld.power * 1000 / 5) - mass * 1000 * 9.81 * 0.002) / (mass * 1000);
      d.innerHTML = `<div class="pult"><button class="close" data-x>✕</button><h2>Zug kaufen</h2>
        <h3 style="color:var(--yel);font-family:'Barlow Condensed'">Lokomotive</h3>
        <div class="cards">${Object.values(LOCOS).map((l) => `<button data-l="${l.id}" class="${l.id === loco ? 'on' : ''}"><b>${esc(l.name)}</b>${l.power} kW · ${l.tractiveEffort} kN · ${Math.round(l.maxSpeed * 3.6)} km/h<br>${l.mass} t · ${fmtMoney(l.price)}${l.traction === 'electric' ? '<br><i>nur auf elektrifizierten Gleisen</i>' : ''}</button>`).join('')}</div>
        <h3 style="color:var(--yel);font-family:'Barlow Condensed'">Güterwagen</h3>
        <div class="cards">${Object.values(WAGONS).map((w) => `<button data-w="${w.id}" class="${w.id === wagon ? 'on' : ''}"><b>${esc(w.name)}</b>${w.capacity} t · ${Math.round(w.maxSpeed * 3.6)} km/h<br>${fmtMoney(w.price)}</button>`).join('')}</div>
        <div class="row" style="margin:10px 0;display:flex;gap:8px;align-items:center">Anzahl Wagen <input type="range" min="1" max="20" value="${count}" id="cnt" style="flex:1"> <b>${count}</b></div>
        <div class="row" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">Einsetzen in <select id="st">${sts.map((s) => `<option value="${s.id}" ${s.id === st ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        <label><input type="checkbox" id="auto" ${auto ? 'checked' : ''}> Automatische Logistik (Route selbst wählen)</label></div>
        <p class="sub">Zuglänge ${Math.round(ld.length + count * (wd.length + 0.8))} m · Gewicht beladen ${Math.round(mass)} t · Nutzlast ${count * wd.capacity} t · v<sub>max</sub> ${Math.round(vmax)} km/h · Anfahrbeschl. ${acc.toFixed(2)} m/s²<br>Wartung ${fmtMoney(ld.maintenance + wd.maintenance * count)} / Jahr</p>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><b style="font-size:20px;font-family:'Barlow Condensed'">${fmtMoney(cost * this.w.costFactor)}</b><button class="go" data-buy>Kaufen</button></div></div>`;
      d.querySelectorAll<HTMLElement>('[data-l]').forEach((b) => b.addEventListener('click', () => { loco = b.dataset.l!; render(); }));
      d.querySelectorAll<HTMLElement>('[data-w]').forEach((b) => b.addEventListener('click', () => { wagon = b.dataset.w!; render(); }));
      (d.querySelector('#cnt') as HTMLInputElement).addEventListener('input', (e) => { count = Number((e.target as HTMLInputElement).value); render(); });
      (d.querySelector('#st') as HTMLSelectElement).addEventListener('change', (e) => { st = Number((e.target as HTMLSelectElement).value); });
      (d.querySelector('#auto') as HTMLInputElement).addEventListener('change', (e) => { auto = (e.target as HTMLInputElement).checked; });
      d.querySelector('[data-x]')!.addEventListener('click', () => d.remove());
      d.querySelector('[data-buy]')!.addEventListener('click', () => {
        const t = this.w.buyTrain(loco, Array(count).fill(wagon), st, [{ station: st, unload: true, load: 'full', wait: 0 }]);
        if (!t) return;
        if (auto) this.autoRoute(t);
        d.remove();
        this.game.select({ kind: 'train', id: t.id });
      });
    };
    d.addEventListener('click', (e) => { if (e.target === d) d.remove(); });
    render(); document.body.appendChild(d);
  }
}
