/**
 * Einstiegspunkt: Hauptmenü, Spielmodi, Speichern/Laden, Einstellungen, Modifikationen.
 */
import { Game } from './Game';
import { World, GameMode } from './sim/World';
import { createScenario } from './sim/Scenario';
import { Goals } from './sim/Goals';
import { UI } from './ui/UI';
import { SaveManager } from './save/SaveManager';
import { GOODS } from './sim/economy/Goods';
import { INDUSTRY_TYPES } from './sim/economy/IndustryTypes';
import { LOCOS, WAGONS } from './sim/train/Vehicles';
import { esc } from './render/Labels';
import { APP_VERSION, REPO, native, isElectron, isAndroidApp, quality, setQuality, latestRelease, versionNewer, openExternal } from './platform/Platform';

let game: Game | null = null;
let ui: UI | null = null;
let campaign = false;
const app = document.getElementById('app')!;
const menu = document.createElement('div'); menu.id = 'menu'; document.body.appendChild(menu);

function applyMods(json: string): string {
  const d = JSON.parse(json);
  const n = (o: object | undefined) => (o ? Object.keys(o).length : 0);
  Object.assign(GOODS, d.goods ?? {}); Object.assign(INDUSTRY_TYPES, d.industries ?? {}); Object.assign(LOCOS, d.locos ?? {}); Object.assign(WAGONS, d.wagons ?? {});
  return `${n(d.goods)} Waren, ${n(d.industries)} Industrien, ${n(d.locos)} Loks, ${n(d.wagons)} Wagen geladen.`;
}
try { const m = localStorage.getItem('rlt-mods'); if (m) applyMods(m); } catch { /* */ }

function setGame(w: World, withGoals: boolean) {
  game?.dispose();
  game = new Game(app, w);
  campaign = withGoals;
  game.goals = withGoals ? new Goals(w) : null;
  ui = new UI(game, { save: saveDialog, load: () => showMenu('load'), menu: () => showMenu('main') });
  if (withGoals) (document.getElementById('goals') as HTMLElement).style.display = '';
  const t = [...w.trains.values()][0];
  if (t) { game.select({ kind: 'train', id: t.id }); }
}

function newGame(mode: GameMode | 'campaign', seed: number) {
  const w = new World(seed, mode === 'campaign' ? 'career' : mode);
  createScenario(w);
  setGame(w, mode === 'campaign');
  hideMenu();
}

function hideMenu() { menu.classList.add('hidden'); (document.getElementById('ui') as HTMLElement).style.display = ''; if (game) { game.cam.setMode('orbit'); game.paused = false; } }
function showMenu(screen: 'main' | 'new' | 'load' | 'settings' | 'mods' | 'quit') {
  menu.classList.remove('hidden');
  (document.getElementById('ui') as HTMLElement).style.display = 'none';
  const back = `<button data-go="main"><small>←</small>Zurück</button>`;
  const resume = game && !menu.dataset.intro ? `<button data-go="resume">Weiterspielen<small>Zurück zum laufenden Spiel</small></button>` : '';
  let body = '';
  if (screen === 'main') body = `${resume}
    <button data-go="new">Neues Spiel<small>Karriere, Kampagne, Endlos, Sandbox, Realismus</small></button>
    <button data-go="load">Spiel laden<small>${SaveManager.list().length} Speicherstände</small></button>
    <button data-go="settings">Einstellungen<small>Grafik, Tageslänge</small></button>
    <button data-go="mods">Modifikationen<small>Waren, Industrien und Fahrzeuge per JSON erweitern</small></button>
    <button data-go="quit">Beenden</button>`;
  if (screen === 'new') body = `
    <button data-mode="career">Karrieremodus<small>6 Mio. € Startkapital – baue ein Logistikimperium auf</small></button>
    <button data-mode="campaign">Kampagne<small>Karriere mit Zielen: Lieferketten aufbauen, Städte wachsen lassen</small></button>
    <button data-mode="endless">Endlosmodus<small>Freies Bauen ohne feste Ziele</small></button>
    <button data-mode="sandbox">Sandbox<small>Unbegrenztes Geld, alles freigeschaltet</small></button>
    <button data-mode="realism">Realismusmodus<small>2,5 Mio. €, 50 % höhere Kosten</small></button>
    <label class="sub" style="display:flex;gap:8px;align-items:center;margin-top:6px">Kartenseed <input id="seed" type="number" value="1234" style="width:120px"></label>${back}`;
  if (screen === 'load') {
    const slots = SaveManager.list();
    body = (slots.length ? slots.map((s) => `<div style="display:flex;gap:6px"><button data-load="${esc(s.key)}" style="flex:1">${esc(s.name)}<small>${esc(s.date)} · gespeichert ${esc(s.saved)}</small></button><button data-del="${esc(s.key)}" class="danger" title="Löschen">✕</button></div>`).join('') : '<p class="sub">Keine Speicherstände vorhanden.</p>')
      + `<details><summary class="sub" style="cursor:pointer">Spielstand als JSON importieren</summary><textarea id="imp" placeholder="JSON hier einfügen"></textarea><button data-go="import">Importieren</button></details>${back}`;
  }
  if (screen === 'settings') {
    const r = game?.r;
    body = `<label class="sub" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="shadows" ${r?.renderer.shadowMap.enabled !== false ? 'checked' : ''}> Schatten</label>
      <label class="sub" style="display:flex;gap:8px;align-items:center">Auflösung <select id="pr"><option value="1">Normal</option><option value="1.5">Hoch</option><option value="2" ${devicePixelRatio >= 2 ? 'selected' : ''}>Maximal</option><option value="0.75">Leistung</option></select></label>
      <label class="sub" style="display:flex;gap:8px;align-items:center">Grafikqualität <select id="q"><option value="low" ${quality === 'low' ? 'selected' : ''}>Niedrig</option><option value="medium" ${quality === 'medium' ? 'selected' : ''}>Mittel</option><option value="high" ${quality === 'high' ? 'selected' : ''}>Hoch</option></select> <small>(nach Neustart)</small></label>
      <label class="sub" style="display:flex;gap:8px;align-items:center">Tag-Nacht-Zyklus <select id="dl"><option value="240">4 min</option><option value="480" selected>8 min</option><option value="960">16 min</option><option value="1e9">immer Tag</option></select></label>${back}`;
  }
  if (screen === 'mods') body = `<p class="sub">Erweitere die Kataloge mit JSON. Beispiel: <code>{"goods":{"salt":{"id":"salt","name":"Salz","unit":"t","cls":"bulk","baseRate":30,"perKm":11,"color":"#eeeeee"}},"industries":{"salt_mine":{...}}}</code></p>
    <textarea id="mod">${esc((() => { try { return localStorage.getItem('rlt-mods') ?? ''; } catch { return ''; } })())}</textarea><div style="display:flex;gap:8px"><button data-go="applymod">Anwenden</button><button data-go="clearmod">Entfernen</button></div><p class="sub" id="modres"></p>${back}`;
  if (screen === 'quit') body = isElectron
    ? `<p class="sub">Danke fürs Spielen! Ungespeicherter Fortschritt geht verloren.</p><button data-go="save">Jetzt speichern</button><button data-go="launcher">Zum Launcher</button><button data-go="exit" class="danger">Spiel beenden</button>${back}`
    : `<p class="sub">Danke fürs Spielen! Dein Fortschritt bleibt gespeichert, wenn du vorher speicherst.</p><button data-go="save">Jetzt speichern</button>${isAndroidApp ? '' : `<p class="sub">Als App: <a href="https://github.com/${REPO}/releases/latest" target="_blank" rel="noopener">Windows &amp; Android herunterladen</a></p>`}${back}`;
  menu.innerHTML = `<div class="box"><h1>Railway &amp; Logistics <span>Tycoon</span></h1><p class="tag">Bahn- und Logistiksimulation · Gleise bauen, Lieferketten betreiben, Städte versorgen</p><div class="items">${body}</div><p class="sub" style="margin-top:10px;opacity:.6;font-size:12px">Version ${APP_VERSION}${isElectron ? ' · Windows' : isAndroidApp ? ' · Android' : ' · Browser'}</p>${updateBanner}</div>`;
  menu.querySelector('[data-update]')?.addEventListener('click', () => { if (update?.apk) openExternal(update.apk); else if (update) openExternal(update.url); });
  menu.querySelectorAll<HTMLElement>('[data-go]').forEach((b) => b.addEventListener('click', () => {
    const g = b.dataset.go!;
    if (g === 'resume') hideMenu();
    else if (g === 'import') { try { const w = World.load(JSON.parse((menu.querySelector('#imp') as HTMLTextAreaElement).value)); setGame(w, false); delete menu.dataset.intro; hideMenu(); } catch { alertMsg('Ungültiger Spielstand.'); } }
    else if (g === 'applymod') { const v = (menu.querySelector('#mod') as HTMLTextAreaElement).value; try { const r = applyMods(v); try { localStorage.setItem('rlt-mods', v); } catch { /* */ } (menu.querySelector('#modres') as HTMLElement).textContent = r; } catch (e) { (menu.querySelector('#modres') as HTMLElement).textContent = 'Fehler: ' + (e as Error).message; } }
    else if (g === 'clearmod') { try { localStorage.removeItem('rlt-mods'); } catch { /* */ } (menu.querySelector('#modres') as HTMLElement).textContent = 'Mods entfernt (wirksam nach Neuladen).'; }
    else if (g === 'save') saveDialog();
    else if (g === 'launcher') native?.quitToLauncher();
    else if (g === 'exit') native?.quit();
    else showMenu(g as any);
  }));
  menu.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => { delete menu.dataset.intro; newGame(b.dataset.mode as any, Number((menu.querySelector('#seed') as HTMLInputElement).value) || 1234); }));
  menu.querySelectorAll<HTMLElement>('[data-load]').forEach((b) => b.addEventListener('click', () => { const w = SaveManager.load(b.dataset.load!); if (w) { setGame(w, false); delete menu.dataset.intro; hideMenu(); w.message('Spielstand geladen.', 'good'); } else alertMsg('Laden fehlgeschlagen.'); }));
  menu.querySelectorAll<HTMLElement>('[data-del]').forEach((b) => b.addEventListener('click', () => { SaveManager.remove(b.dataset.del!); showMenu('load'); }));
  const sh = menu.querySelector('#shadows') as HTMLInputElement | null;
  sh?.addEventListener('change', () => { if (game) { game.r.renderer.shadowMap.enabled = sh.checked; game.r.scene.traverse((o: any) => { if (o.material) o.material.needsUpdate = true; }); } });
  (menu.querySelector('#pr') as HTMLSelectElement | null)?.addEventListener('change', (e) => { if (game) { game.r.renderer.setPixelRatio(Number((e.target as HTMLSelectElement).value)); game.r.resize(app); } });
  (menu.querySelector('#q') as HTMLSelectElement | null)?.addEventListener('change', (e) => setQuality((e.target as HTMLSelectElement).value as any));
  (menu.querySelector('#dl') as HTMLSelectElement | null)?.addEventListener('change', (e) => { if (game) { const v = Number((e.target as HTMLSelectElement).value); game.r.dayLength = v; if (v > 1e8) game.r.timeOfDay = 0.45; } });
  // Hintergrund: Kamerafahrt am ersten Zug
  if (game && menu.dataset.intro) { const t = [...game.world.trains.values()][0]; if (t) game.followTrain(t.id, 'cinematic'); }
}

// ── Update-Prüfung (Android-App; die Windows-App aktualisiert sich über den Launcher) ──
let update: Awaited<ReturnType<typeof latestRelease>> = null;
let updateBanner = '';
if (isAndroidApp) {
  latestRelease().then((r) => {
    if (!r || !versionNewer(r.version, APP_VERSION)) return;
    update = r;
    updateBanner = `<button data-update style="margin-top:8px;border-color:#f5c518">⬇ Update auf Version ${esc(r.version)} verfügbar<small>Tippen zum Herunterladen und Installieren der neuen APK</small></button>`;
    if (!menu.classList.contains('hidden')) { menu.querySelector('.box')?.insertAdjacentHTML('beforeend', updateBanner); menu.querySelector('[data-update]')?.addEventListener('click', () => openExternal(r.apk ?? r.url)); }
    game?.world.message(`Update verfügbar: Version ${r.version} – im Hauptmenü herunterladen.`, 'good');
  });
}

function alertMsg(text: string) { game?.world.message(text, 'warn'); const p = menu.querySelector('.tag'); if (p) p.textContent = text; }

function saveDialog() {
  if (!game) return;
  if (!SaveManager.available()) { game.world.message('Speichern nicht möglich: Browser-Speicher ist nicht verfügbar.', 'bad'); return; }
  const slot = `s${Date.now()}`;
  const ok = SaveManager.save(game.world, slot, `${campaign ? 'Kampagne' : modeName(game.world.mode)} – ${game.world.dateString()}`);
  game.world.message(ok ? 'Spiel gespeichert.' : 'Speichern fehlgeschlagen (Speicher voll?).', ok ? 'good' : 'bad');
}
function modeName(m: GameMode) { return { career: 'Karriere', sandbox: 'Sandbox', endless: 'Endlos', realism: 'Realismus' }[m]; }

// Autosave alle 5 Minuten
setInterval(() => { if (game && menu.classList.contains('hidden') && SaveManager.available()) SaveManager.save(game.world, 'auto', `Autosave – ${game.world.dateString()}`); }, 5 * 60 * 1000);

// Start: Welt im Hintergrund erzeugen, Menü darüber
requestAnimationFrame(() => {
  const w = new World(1234, 'career');
  createScenario(w);
  setGame(w, false);
  game!.r.timeOfDay = 0.36;
  menu.dataset.intro = '1';
  showMenu('main');
  // Intro: "Weiterspielen" startet direkt das Startszenario
  const items = menu.querySelector('.items')!;
  const play = document.createElement('button');
  play.innerHTML = 'Spielen<small>Startszenario: Kohle für das Kraftwerk</small>';
  play.addEventListener('click', () => { delete menu.dataset.intro; hideMenu(); if (game) { game.cam.target.set(-380, 15, 160); game.cam.distance = 320; game.cam.pitch = 0.42; game.cam.yaw = 0.55; } });
  items.prepend(play);
  document.getElementById('loading')?.remove();
});

// Debug-Zugriff
(window as any).rlt = { get game() { return game; }, get ui() { return ui; } };
