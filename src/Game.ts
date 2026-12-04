/**
 * Spielsteuerung: verbindet Simulation (World), Rendering, Werkzeuge und Benutzeroberfläche.
 * Feste Simulationsschrittweite mit Zeitraffer; Rendering läuft unabhängig davon.
 */
import * as THREE from 'three';
import { Vec3 } from './core/math';
import { World, SIM_STEP } from './sim/World';
import { SceneRenderer, Weather } from './render/SceneRenderer';
import { CameraController } from './render/CameraController';
import { TerrainView } from './render/TerrainView';
import { Vegetation } from './render/Vegetation';
import { TrackView } from './render/TrackView';
import { TrainView } from './render/TrainView';
import { WorldView } from './render/WorldView';
import { Particles } from './render/Particles';
import { Overlay, ViewMode } from './render/Overlay';
import { Labels } from './render/Labels';
import { BulldozeTool, IndustryTool, SelectTool, SignalTool, StationTool, Tool, ToolContext, ToolId, TrackTool } from './tools/Tools';
import { obbOverlap, stationOBB } from './sim/World';
import { Goals } from './sim/Goals';

export type Selection = { kind: 'train' | 'station' | 'industry' | 'town'; id: number } | null;

export class Game {
  r: SceneRenderer;
  cam: CameraController;
  private lastMove: { x: number; y: number } | null = null;
  terrainView: TerrainView;
  veg: Vegetation;
  trackView: TrackView;
  trainView: TrainView;
  worldView: WorldView;
  particles = new Particles();
  overlay: Overlay;
  labels: Labels;
  tools: Record<ToolId, Tool>;
  tool: Tool;
  speed = 1;
  paused = false;
  selection: Selection = null;
  autoWeather = true;
  goals: Goals | null = null;
  private acc = 0;
  private last = performance.now();
  private weatherTimer = 60;
  private down: { x: number; y: number; btn: number } | null = null;
  private running = true;
  onHint: (t: string, k?: 'info' | 'bad' | 'good') => void = () => {};
  onSelect: (s: Selection) => void = () => {};
  onFrame: () => void = () => {};

  constructor(private container: HTMLElement, public world: World) {
    this.r = new SceneRenderer(container);
    const scene = this.r.scene;
    this.terrainView = new TerrainView(world.terrain, scene);
    this.veg = new Vegetation(world.terrain, (x, z) => this.blocked(x, z));
    scene.add(this.veg.group);
    this.trackView = new TrackView(world.graph, world.terrain, world.lock);
    scene.add(this.trackView.group);
    this.trainView = new TrainView(world, this.particles);
    scene.add(this.trainView.group);
    this.worldView = new WorldView(world, this.particles);
    scene.add(this.worldView.group);
    scene.add(this.particles.points);
    this.overlay = new Overlay(world);
    scene.add(this.overlay.group);
    const labelRoot = document.getElementById('labels')!;
    this.labels = new Labels(world, labelRoot, (id) => this.trainView.headPose(id)?.pos ?? null);
    this.labels.onClick = (kind, id) => this.select({ kind, id });
    this.cam = new CameraController(this.r.camera, this.r.renderer.domElement, (x, z) => world.terrain.heightAt(x, z));
    this.cam.target.set(-100, 15, 150);
    this.cam.yaw = 0.35; this.cam.pitch = 0.55; this.cam.distance = 520;
    this.trackView.syncSignals();

    const ctx: ToolContext = {
      world, trackView: this.trackView, scene,
      hint: (t, k) => this.onHint(t, k),
      onBuilt: () => { this.trackView.syncSignals(); this.overlay.rebuild(); },
    };
    this.tools = { select: new SelectTool(ctx), track: new TrackTool(ctx), station: new StationTool(ctx), signal: new SignalTool(ctx), bulldoze: new BulldozeTool(ctx), industry: new IndustryTool(ctx) };
    this.tool = this.tools.select;

    // Bäume bei Bau entfernen
    world.graph.listeners.push((e) => { if (e.type === 'add') this.veg.clearAlong(e.seg.sample(6).map((s) => s.p), 9); });
    world.bus.on('industryAdded', (i) => this.clearRect(i.pos, i.angle, i.type.footprint.l + 10, i.type.footprint.w + 10));
    world.bus.on('stationAdded', (s) => { const o = stationOBB(s.pos, s.angle, s.tracks, s.platformLength); this.clearRect(o.c, o.a, o.l + 20, o.w + 20); });
    world.bus.on('signalsChanged', () => this.trackView.syncSignals());
    world.terrain.onChange(() => (this.vegDirty = true));

    this.bindInput();
    this.applySeason(true);
    requestAnimationFrame(this.frame);
  }
  private vegDirty = false;
  private vegTimer = 0;

  private blocked(x: number, z: number) {
    const w = this.world;
    for (const t of w.towns.values()) { const ext = Math.sqrt(t.population) * 1.6 + 40; if (Math.abs(x - t.center.x) < ext && Math.abs(z - t.center.z) < ext) return true; }
    const o = { c: { x, y: 0, z }, a: 0, l: 6, w: 6 };
    if (w.footprints().some((f) => obbOverlap({ ...f, l: f.l + 16, w: f.w + 16 }, o))) return true;
    if (w.graph.nearest({ x, y: 0, z }, 9)) return true;
    return false;
  }
  private clearRect(c: Vec3, a: number, l: number, w: number) {
    const pts: { x: number; z: number }[] = [];
    for (let u = -l / 2; u <= l / 2; u += 8) for (let v = -w / 2; v <= w / 2; v += 8) pts.push({ x: c.x + Math.cos(a) * u - Math.sin(a) * v, z: c.z + Math.sin(a) * u + Math.cos(a) * v });
    this.veg.clearAlong(pts, 8);
  }

  setTool(id: ToolId) { this.tool.deactivate(); this.tool = this.tools[id]; this.tool.activate(); this.onHint(''); }
  setView(m: ViewMode) { this.overlay.setMode(m); this.labels.mode = m; }
  setWeather(w: Weather | 'auto') { if (w === 'auto') this.autoWeather = true; else { this.autoWeather = false; this.r.setWeather(w); } }

  select(s: Selection) {
    this.selection = s; this.onSelect(s);
    if (s?.kind === 'train') this.trackView.highlightSeg(null);
  }
  followTrain(id: number, mode: 'follow' | 'cab' | 'cinematic') {
    this.cam.followFn = () => (this.cam.mode === 'cab' ? this.trainView.noseCam(id) : this.trainView.headPose(id));
    this.cam.setMode(mode);
    if (mode === 'follow') this.cam.distance = Math.min(this.cam.distance, 140);
  }
  focus(p: Vec3, dist = 300) { this.cam.focusOn(new THREE.Vector3(p.x, p.y, p.z), dist); }

  /** Schnitt Mausstrahl ↔ Höhenfeld (Ray-Marching statt Mesh-Raycast → schnell). */
  groundAt(clientX: number, clientY: number): Vec3 | null {
    const rect = this.r.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.r.camera);
    const o = ray.ray.origin, d = ray.ray.direction; const T = this.world.terrain;
    let prev = 0, step = 4;
    for (let t = 0; t < 8000; t += step) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (!T.inBounds(x, z)) { if (t > 100) break; continue; }
      if (y <= Math.max(T.heightAt(x, z), -0.2)) {
        let a = prev, b = t;
        for (let i = 0; i < 12; i++) { const m = (a + b) / 2; const yy = o.y + d.y * m; if (yy <= T.heightAt(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; }
        return { x: o.x + d.x * b, y: o.y + d.y * b, z: o.z + d.z * b };
      }
      prev = t; step = Math.max(2, t * 0.01);
    }
    return null;
  }

  private pickObject(clientX: number, clientY: number): Selection {
    const rect = this.r.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.r.camera);
    const hits = ray.intersectObjects([this.trainView.group, this.worldView.group], true);
    for (const h of hits) {
      const t = this.trainView.pickTrain(h.object); if (t != null) return { kind: 'train', id: t };
      const p = this.worldView.pick(h.object); if (p?.industry != null) return { kind: 'industry', id: p.industry }; if (p?.station != null) return { kind: 'station', id: p.station };
    }
    // Stationen auch über Gleis anklickbar
    const g = this.groundAt(clientX, clientY);
    if (g) { const s = this.world.graph.nearest(g, 6); if (s?.seg.stationId != null) return { kind: 'station', id: s.seg.stationId }; }
    return null;
  }

  private bindInput() {
    const el = this.r.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      // Zweiter Finger: laufende "Klick"-Geste verwerfen
      if (e.pointerType === 'touch' && this.down) { this.down = null; return; }
      this.down = { x: e.clientX, y: e.clientY, btn: e.button };
      // Langes Drücken (Touch) = Rechtsklick: Werkzeug abbrechen
      if (e.pointerType === 'touch') {
        const d = this.down;
        setTimeout(() => { if (this.down === d && this.lastMove && Math.hypot(this.lastMove.x - d.x, this.lastMove.y - d.y) < 12) { this.down = null; this.tool.cancel(); this.onHint('Abgebrochen'); } }, 650);
        this.lastMove = { x: e.clientX, y: e.clientY };
      }
    });
    el.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') this.lastMove = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointermove', (e) => { if (!this.down || this.down.btn === 0) this.tool.move(this.groundAt(e.clientX, e.clientY), e); });
    el.addEventListener('pointerup', (e) => {
      const d = this.down; this.down = null; if (!d) return;
      if (e.pointerType === 'touch' && this.cam.multiTouch) return;
      const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) > (e.pointerType === 'touch' ? 12 : 5);
      if (moved) return;
      if (e.button === 2) { this.tool.cancel(); if (this.tool.id !== 'select') { this.onHint('Abgebrochen'); } return; }
      if (e.button !== 0) return;
      if (this.tool.id === 'select') { this.select(this.pickObject(e.clientX, e.clientY)); return; }
      this.tool.click(this.groundAt(e.clientX, e.clientY), e);
      this.tool.move(this.groundAt(e.clientX, e.clientY), e);
    });
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
      if (e.key === 'Escape') { if (this.tool.id !== 'select') this.setTool('select'); else this.select(null); if (this.cam.mode !== 'orbit') this.cam.setMode('orbit'); }
      if (e.key === ' ') { this.paused = !this.paused; e.preventDefault(); }
      if (e.key === 'PageUp' || e.key === 'PageDown') e.preventDefault();
      this.tool.key(e);
    });
  }

  private seasonIdx() { const m = Math.floor(this.world.yearPhase * 12); return m === 11 || m <= 1 ? 0 : m <= 4 ? 1 : m <= 7 ? 2 : 3; }
  private applySeason(force = false) {
    const s = this.seasonIdx();
    this.terrainView.setSeason(s); this.veg.setSeason(s);
    if (force) this.r.setWeather('clear');
  }

  private frame = (now: number) => {
    if (!this.running) return;
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    let simDt = 0;
    if (!this.paused) {
      this.acc += dt * this.speed;
      let n = 0;
      while (this.acc >= SIM_STEP && n < 400) { this.world.step(SIM_STEP); this.acc -= SIM_STEP; n++; simDt += SIM_STEP; }
      if (n >= 400) this.acc = 0;
    }
    // Wetter automatisch nach Jahreszeit
    if (this.autoWeather && simDt > 0) {
      this.weatherTimer -= simDt;
      if (this.weatherTimer <= 0) {
        this.weatherTimer = 90 + Math.random() * 120;
        const s = this.seasonIdx(); const r = Math.random();
        const w: Weather = s === 0 ? (r < 0.35 ? 'snow' : r < 0.55 ? 'cloudy' : r < 0.7 ? 'fog' : 'clear') : s === 3 ? (r < 0.25 ? 'rain' : r < 0.45 ? 'fog' : r < 0.7 ? 'cloudy' : 'clear') : (r < 0.15 ? 'rain' : r < 0.35 ? 'cloudy' : 'clear');
        this.r.setWeather(w);
      }
    }
    this.applySeason();
    if (this.vegDirty) { this.vegTimer += dt; if (this.vegTimer > 1.5) { this.vegTimer = 0; this.vegDirty = false; this.veg.refresh(); } }
    this.goals?.update();
    this.cam.update(dt);
    const focus = this.cam.mode === 'orbit' || this.cam.mode === 'follow' ? this.cam.target : this.r.camera.position;
    this.r.update(simDt > 0 ? simDt : 0, focus.clone(), this.cam.distance, this.world.yearPhase, dt);
    const night = this.r.night;
    this.trainView.update(simDt, night, this.r.camera.position);
    this.worldView.update(dt, simDt, night, this.r.camera.position);
    this.trackView.updateSignals((id) => { const t = this.world.trains.get(id); return t ? t.track[t.cur]?.seg : undefined; });
    this.particles.update(simDt > 0 ? simDt : dt * 0.2, 0.35 + 0.65 * (1 - night), this.r.scene, this.container.clientHeight);
    this.terrainView.update(performance.now() / 1000);
    this.overlay.update(dt);
    this.labels.update(this.r.camera, this.container.clientWidth, this.container.clientHeight, dt);
    this.r.render();
    this.onFrame();
  };

  dispose() { this.running = false; this.r.renderer.dispose(); this.r.renderer.domElement.remove(); document.getElementById('labels')!.innerHTML = ''; }
}
