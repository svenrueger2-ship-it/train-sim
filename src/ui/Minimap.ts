/** Kartenansicht: Relief, Gleise, Bahnhöfe, Industrien, Städte und Züge; Klick springt dorthin. */
import { Game } from '../Game';
import { GOODS } from '../sim/economy/Goods';

export class Minimap {
  el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private base: HTMLCanvasElement;
  private baseVersion = -1;

  constructor(private game: Game, root: HTMLElement) {
    this.el = document.createElement('div'); this.el.id = 'minimap'; this.el.className = 'ui pult';
    this.canvas = document.createElement('canvas'); this.canvas.width = this.canvas.height = 512;
    this.el.appendChild(this.canvas); root.appendChild(this.el);
    this.base = document.createElement('canvas'); this.base.width = this.base.height = 256;
    this.canvas.addEventListener('click', (e) => {
      const r = this.canvas.getBoundingClientRect(); const T = game.world.terrain;
      const x = ((e.clientX - r.left) / r.width - 0.5) * T.size, z = ((e.clientY - r.top) / r.height - 0.5) * T.size;
      game.focus({ x, y: T.heightAt(x, z), z }, game.cam.distance);
    });
  }
  toggleBig() { this.el.classList.toggle('big'); }

  private drawBase() {
    const T = this.game.world.terrain; const ctx = this.base.getContext('2d')!; const img = ctx.createImageData(256, 256);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
      const x = (i / 256 - 0.5) * T.size, z = (j / 256 - 0.5) * T.size; const h = T.heightAt(x, z); const s = T.slopeAt(x, z);
      let r: number, g: number, b: number;
      if (h < 0) { r = 30; g = 70; b = 96; } else if (h > 170) { r = g = b = 225; } else if (s > 0.5) { r = 120; g = 118; b = 112; } else { const k = Math.min(1, h / 140); r = 74 + k * 60; g = 104 + k * 30; b = 56 + k * 40; }
      const shade = 1 - Math.min(0.4, s * 0.6);
      const p = (j * 256 + i) * 4; img.data[p] = r * shade; img.data[p + 1] = g * shade; img.data[p + 2] = b * shade; img.data[p + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  draw() {
    const w = this.game.world; const T = w.terrain;
    if (this.baseVersion !== w.graph.version) { this.drawBase(); this.baseVersion = w.graph.version; }
    const ctx = this.canvas.getContext('2d')!; const S = 512; const k = S / T.size; const X = (x: number) => (x + T.size / 2) * k;
    ctx.drawImage(this.base, 0, 0, S, S);
    for (const t of w.towns.values()) { ctx.fillStyle = '#d9c9a8'; const r = Math.sqrt(t.population) * 0.5; ctx.fillRect(X(t.center.x) - r, X(t.center.z) - r, r * 2, r * 2); ctx.fillStyle = '#fff'; ctx.font = '600 15px Barlow Condensed'; ctx.fillText(t.name, X(t.center.x) + r + 3, X(t.center.z) + 4); }
    for (const i of w.industries.values()) { ctx.fillStyle = '#f5c518'; ctx.fillRect(X(i.pos.x) - 5, X(i.pos.z) - 5, 10, 10); }
    ctx.strokeStyle = '#111'; ctx.lineWidth = 3;
    for (const s of w.graph.segments.values()) { ctx.beginPath(); for (let i = 0; i <= 8; i++) { const p = s.posAt((i / 8) * s.length); i ? ctx.lineTo(X(p.x), X(p.z)) : ctx.moveTo(X(p.x), X(p.z)); } ctx.strokeStyle = s.stationId != null ? '#5aa9ff' : '#1a1a1a'; ctx.stroke(); }
    for (const t of w.trains.values()) {
      const p = this.game.trainView.headPose(t.id); if (!p) continue;
      const good = t.vehicles.find((v) => v.cargo.good)?.cargo.good;
      ctx.fillStyle = good ? (GOODS[good].color === '#2b2b2e' ? '#ff7a45' : GOODS[good].color) : '#3ecf6e';
      ctx.beginPath(); ctx.arc(X(p.pos.x), X(p.pos.z), 6, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    // Sichtbereich
    const c = this.game.cam.target; ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 2; const r = this.game.cam.distance * k * 0.8;
    ctx.strokeRect(X(c.x) - r, X(c.z) - r * 0.7, r * 2, r * 1.4);
  }
}
