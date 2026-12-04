/**
 * Kamera: Orbit/RTS-Steuerung, Zugverfolgung, Führerstandsansicht, Kamerafahrt entlang der Strecke
 * und freie First-Person-Kamera.
 *  - Rechte Maustaste: drehen · Mittlere/Shift+Rechts: schwenken · Mausrad: Zoom
 *  - WASD/Pfeile: bewegen · Q/E: drehen · R/F: neigen
 */
import * as THREE from 'three';

export type CamMode = 'orbit' | 'follow' | 'cab' | 'free' | 'cinematic';

export class CameraController {
  target = new THREE.Vector3(0, 0, 0);
  distance = 420;
  yaw = -0.6;
  pitch = 0.72;
  mode: CamMode = 'orbit';
  followFn: (() => { pos: THREE.Vector3; dir: THREE.Vector3 } | null) | null = null;
  private keys = new Set<string>();
  private drag: { btn: number; x: number; y: number } | null = null;
  private fpYaw = 0; private fpPitch = 0;
  private smoothTarget = new THREE.Vector3();
  private cinT = 0;
  private touches = new Map<number, { x: number; y: number }>();
  private touchRef: { n: number; x: number; y: number; d: number; a: number } | null = null;
  /** true, solange eine Mehrfinger-Geste läuft (verhindert versehentliche Klicks) */
  multiTouch = false;

  constructor(private cam: THREE.PerspectiveCamera, private dom: HTMLElement, private groundAt: (x: number, z: number) => number) {
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.style.touchAction = 'none';
    // ── Touch: 1 Finger schwenken (bzw. umsehen), 2 Finger zoomen / drehen / neigen ──
    dom.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size >= 2) this.multiTouch = true;
      this.touchRef = null;
    });
    const endTouch = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      this.touches.delete(e.pointerId); this.touchRef = null;
      if (this.touches.size === 0) setTimeout(() => { if (this.touches.size === 0) this.multiTouch = false; }, 0);
    };
    dom.addEventListener('pointerup', endTouch);
    dom.addEventListener('pointercancel', endTouch);
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch' || !this.touches.has(e.pointerId)) return;
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pts = [...this.touches.values()];
      if (pts.length === 1) {
        const p = pts[0];
        if (this.touchRef && this.touchRef.n === 1) {
          const dx = p.x - this.touchRef.x, dy = p.y - this.touchRef.y;
          if (this.mode === 'free' || this.mode === 'cab') { this.fpYaw -= dx * 0.005; this.fpPitch = THREE.MathUtils.clamp(this.fpPitch - dy * 0.005, -1.4, 1.4); }
          else if (!this.multiTouch) this.pan(-dx * this.distance * 0.0022, -dy * this.distance * 0.0022);
        }
        this.touchRef = { n: 1, x: p.x, y: p.y, d: 0, a: 0 };
      } else {
        const [a, b] = pts;
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
        const r = this.touchRef;
        if (r && r.n === 2) {
          if (this.mode !== 'free' && d > 10 && r.d > 10) this.distance = THREE.MathUtils.clamp(this.distance * (r.d / d), 12, 2600);
          let da = ang - r.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
          this.yaw += da;
          this.pitch = THREE.MathUtils.clamp(this.pitch + (cy - r.y) * 0.005, 0.08, 1.52);
          this.pan(-(cx - r.x) * this.distance * 0.0016, 0);
        }
        this.touchRef = { n: 2, x: cx, y: cy, d, a: ang };
      }
    });
    dom.addEventListener('pointerdown', (e) => { if (e.button === 1 || e.button === 2) { this.drag = { btn: e.button, x: e.clientX, y: e.clientY }; dom.setPointerCapture(e.pointerId); } });
    dom.addEventListener('pointerup', (e) => { if (this.drag && e.button === this.drag.btn) this.drag = null; });
    dom.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y; this.drag.x = e.clientX; this.drag.y = e.clientY;
      if (this.mode === 'free' || this.mode === 'cab') { this.fpYaw -= dx * 0.004; this.fpPitch = THREE.MathUtils.clamp(this.fpPitch - dy * 0.004, -1.4, 1.4); return; }
      if (this.drag.btn === 2 && !e.shiftKey) { this.yaw -= dx * 0.005; this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.004, 0.08, 1.52); }
      else { this.pan(-dx * this.distance * 0.0016, -dy * this.distance * 0.0016); }
    });
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.mode === 'free') return;
      this.distance = THREE.MathUtils.clamp(this.distance * Math.pow(1.0015, e.deltaY), 12, 2600);
    }, { passive: false });
    window.addEventListener('keydown', (e) => { if ((e.target as HTMLElement)?.tagName === 'INPUT') return; this.keys.add(e.key.toLowerCase()); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }

  pan(right: number, forward: number) {
    const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.target.addScaledVector(r, right).addScaledVector(f, -forward);
    if (this.mode === 'follow') this.mode = 'orbit';
  }

  setMode(m: CamMode) {
    this.mode = m;
    if (m === 'free') { this.fpYaw = this.yaw + Math.PI; this.fpPitch = -0.2; }
    if (m === 'cab') { this.fpYaw = 0; this.fpPitch = -0.05; }
    if (m === 'cinematic') this.cinT = 0;
  }
  focusOn(p: THREE.Vector3, dist?: number) { this.target.copy(p); if (dist) this.distance = dist; if (this.mode !== 'orbit') this.mode = 'orbit'; }

  update(dt: number) {
    const k = this.keys;
    const sp = (k.has('shift') ? 3 : 1) * dt;
    if (this.mode === 'free') {
      const f = new THREE.Vector3(Math.sin(this.fpYaw) * Math.cos(this.fpPitch), Math.sin(this.fpPitch), Math.cos(this.fpYaw) * Math.cos(this.fpPitch));
      const r = new THREE.Vector3(-Math.cos(this.fpYaw), 0, Math.sin(this.fpYaw));
      const v = 40 * sp;
      if (k.has('w') || k.has('arrowup')) this.cam.position.addScaledVector(f, v);
      if (k.has('s') || k.has('arrowdown')) this.cam.position.addScaledVector(f, -v);
      if (k.has('a') || k.has('arrowleft')) this.cam.position.addScaledVector(r, -v);
      if (k.has('d') || k.has('arrowright')) this.cam.position.addScaledVector(r, v);
      const gh = this.groundAt(this.cam.position.x, this.cam.position.z) + 1.8;
      if (this.cam.position.y < gh) this.cam.position.y = gh;
      this.cam.lookAt(this.cam.position.clone().add(f));
      return;
    }
    const pan = this.distance * 0.9 * sp;
    if (k.has('w') || k.has('arrowup')) this.pan(0, pan);
    if (k.has('s') || k.has('arrowdown')) this.pan(0, -pan);
    if (k.has('a') || k.has('arrowleft')) this.pan(-pan, 0);
    if (k.has('d') || k.has('arrowright')) this.pan(pan, 0);
    if (k.has('q')) this.yaw += 1.2 * dt;
    if (k.has('e')) this.yaw -= 1.2 * dt;
    if (k.has('r')) this.pitch = Math.min(1.52, this.pitch + dt);
    if (k.has('f')) this.pitch = Math.max(0.08, this.pitch - dt);
    if (k.has('+') || k.has('=')) this.distance = Math.max(12, this.distance * (1 - dt));
    if (k.has('-')) this.distance = Math.min(2600, this.distance * (1 + dt));

    const fol = (this.mode === 'follow' || this.mode === 'cab' || this.mode === 'cinematic') && this.followFn ? this.followFn() : null;
    if (this.mode === 'cab' && fol) {
      const d = fol.dir.clone().normalize();
      const eye = fol.pos.clone().add(new THREE.Vector3(0, 3.7, 0));
      this.cam.position.lerp(eye, Math.min(1, dt * 12));
      const yaw = Math.atan2(d.x, d.z) + this.fpYaw;
      const look = new THREE.Vector3(Math.sin(yaw) * Math.cos(this.fpPitch), Math.sin(this.fpPitch) + d.y, Math.cos(yaw) * Math.cos(this.fpPitch));
      this.cam.lookAt(this.cam.position.clone().add(look));
      return;
    }
    if (this.mode === 'cinematic' && fol) {
      // Kamerafahrt: wechselnde Perspektiven entlang des Zuges
      this.cinT += dt;
      const phase = Math.floor(this.cinT / 9) % 3;
      const d = fol.dir.clone().setY(0).normalize(); const side = new THREE.Vector3(-d.z, 0, d.x);
      let eye: THREE.Vector3;
      if (phase === 0) eye = fol.pos.clone().addScaledVector(d, 60).addScaledVector(side, 14);
      else if (phase === 1) eye = fol.pos.clone().addScaledVector(side, 30 + 10 * Math.sin(this.cinT * 0.3)).addScaledVector(d, -20);
      else eye = fol.pos.clone().addScaledVector(d, -90).addScaledVector(side, -25);
      eye.y = Math.max(this.groundAt(eye.x, eye.z) + 3, fol.pos.y + (phase === 2 ? 28 : 4));
      this.cam.position.lerp(eye, Math.min(1, dt * 1.5));
      this.cam.lookAt(fol.pos.clone().add(new THREE.Vector3(0, 2.5, 0)));
      return;
    }
    if (this.mode === 'follow' && fol) this.target.lerp(fol.pos, Math.min(1, dt * 6));
    this.smoothTarget.lerp(this.target, Math.min(1, dt * 10));
    if (this.smoothTarget.distanceTo(this.target) > this.distance * 2) this.smoothTarget.copy(this.target);
    const t = this.smoothTarget;
    const gh = this.groundAt(t.x, t.z);
    t.y += (gh - t.y) * Math.min(1, dt * 5);
    const off = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)).multiplyScalar(this.distance);
    const pos = t.clone().add(off);
    const minH = this.groundAt(pos.x, pos.z) + 3;
    if (pos.y < minH) pos.y = minH;
    this.cam.position.copy(pos);
    this.cam.lookAt(t);
  }
}
