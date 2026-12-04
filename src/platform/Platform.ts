// Plattform-Erkennung (Browser, Windows-App, Android-App), Grafikqualität und Update-Prüfung.
declare const __APP_VERSION__: string;

export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
export const REPO = 'svenrueger2-ship-it/train-sim';

interface NativeBridge { isElectron: true; quitToLauncher(): void; quit(): void; toggleFullscreen(): void }
export const native: NativeBridge | null = (globalThis as any).rltNative ?? null;
export const isElectron = !!native;
export const isAndroidApp = !!(globalThis as any).Capacitor?.isNativePlatform?.();
export const isTouch = typeof window !== 'undefined' && (('ontouchstart' in window) || navigator.maxTouchPoints > 0);
export const isMobile = isAndroidApp || (isTouch && typeof window !== 'undefined' && Math.min(screen.width, screen.height) < 900);

export type Quality = 'low' | 'medium' | 'high';
function readQuality(): Quality {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('quality') : null;
  let stored: string | null = null;
  try { stored = localStorage.getItem('rlt-quality'); } catch { /* */ }
  const v = q ?? stored;
  if (v === 'low' || v === 'medium' || v === 'high') return v;
  return isMobile ? 'low' : 'high';
}
export const quality: Quality = typeof window !== 'undefined' ? readQuality() : 'high';
export function setQuality(q: Quality) { try { localStorage.setItem('rlt-quality', q); } catch { /* */ } }

/** Konkrete Grafikparameter je Qualitätsstufe */
export const gfx = {
  pixelRatio: Math.min(typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1),
  shadowMap: quality === 'high' ? 4096 : quality === 'medium' ? 2048 : 1024,
  shadows: quality !== 'low',
  antialias: quality !== 'low',
  treeSpacing: quality === 'high' ? 8 : quality === 'medium' ? 10 : 13,
};

export function versionNewer(a: string, b: string): boolean {
  const pa = a.replace(/^v/, '').split('.').map(Number), pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0; }
  return false;
}

export interface ReleaseInfo { version: string; url: string; notes: string; apk?: string; exe?: string }

export async function latestRelease(): Promise<ReleaseInfo | null> {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) return null;
    const j = await r.json();
    const assets: { name: string; browser_download_url: string }[] = j.assets ?? [];
    return {
      version: String(j.tag_name ?? '').replace(/^v/, ''), url: j.html_url, notes: j.body ?? '',
      apk: assets.find((a) => a.name.endsWith('.apk'))?.browser_download_url,
      exe: assets.find((a) => a.name.endsWith('.exe'))?.browser_download_url,
    };
  } catch { return null; }
}

/** Externe Adresse öffnen (Android: System-Browser bzw. Paketinstallation) */
export function openExternal(url: string) {
  const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}
