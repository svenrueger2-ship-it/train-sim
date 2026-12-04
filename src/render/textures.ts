/** Prozedurale Texturen (Canvas) – keine externen Assets nötig. */
import * as THREE from 'three';
import { SimplexNoise } from '../core/noise';

export function noiseTexture(size = 256, _scale = 0.05, seed = 7, contrast = 0.25): THREE.CanvasTexture {
  // Periodische Value-Noise (mehrere Oktaven) → nahtlos kachelbar, ohne Wirbelmuster
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d')!; const img = ctx.createImageData(size, size);
  let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const acc = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (const cells of [4, 8, 16, 32, 64, 128]) {
    const grid = new Float32Array(cells * cells).map(() => rnd() * 2 - 1);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells, gy = (y / size) * cells; const i = Math.floor(gx), j = Math.floor(gy); const fx = gx - i, fy = gy - j;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const g = (a: number, b: number) => grid[((b % cells) * cells) + (a % cells)];
      const v = (g(i, j) * (1 - sx) + g(i + 1, j) * sx) * (1 - sy) + (g(i, j + 1) * (1 - sx) + g(i + 1, j + 1) * sx) * sy;
      acc[y * size + x] += v * amp;
    }
    total += amp; amp *= 0.6;
  }
  for (let k = 0; k < size * size; k++) {
    const v = Math.max(0, Math.min(255, 205 + (acc[k] / total) * 255 * contrast * 1.6));
    img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = v; img.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function waterNormalTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d')!; const img = ctx.createImageData(size, size);
  const n = new SimplexNoise(99);
  const h = (x: number, y: number) => { const a = (x / size) * Math.PI * 2, b = (y / size) * Math.PI * 2; return n.noise2(Math.cos(a) * 3 + 5, Math.sin(a) * 3 + Math.cos(b) * 3) * 0.6 + n.noise2(Math.sin(b) * 6, Math.cos(a) * 6) * 0.4; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
    const i = (y * size + x) * 4;
    img.data[i] = 128 + dx * 160; img.data[i + 1] = 128 + dy * 160; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function smokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Fensterfassade für Gebäude (Tag: dunkle Scheiben, Nacht: emissive Map) */
export function windowTexture(lit: boolean, seed = 3): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = lit ? '#000' : '#ffffff'; ctx.fillRect(0, 0, 64, 128);
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let y = 6; y < 128; y += 16) for (let x = 5; x < 64; x += 15) {
    if (lit) { const on = rnd() < 0.6; ctx.fillStyle = on ? `rgb(255,${200 + rnd() * 40},${120 + rnd() * 60})` : '#000'; }
    else ctx.fillStyle = '#4a5560';
    ctx.fillRect(x, y, 8, 9);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
