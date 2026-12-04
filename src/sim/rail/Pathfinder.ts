/**
 * Routensuche auf gerichteten Segmenten (Dijkstra, Kosten = Fahrzeit).
 * Besetzte/reservierte Segmente anderer Züge können ausgeschlossen oder
 * mit Strafkosten belegt werden → automatische Stauumfahrung.
 */
import { DirSeg, TrackGraph } from './TrackGraph';

const key = (d: DirSeg) => d.seg * 2 + (d.dir === 1 ? 1 : 0);

export interface PathOptions {
  /** Segmente, die gar nicht befahren werden dürfen */
  blocked?: (segId: number) => boolean;
  /** Zusatzkosten in Sekunden */
  penalty?: (segId: number) => number;
  maxSpeed?: number;
}

export function findPath(g: TrackGraph, starts: DirSeg[], isGoal: (d: DirSeg) => boolean, opts: PathOptions = {}): DirSeg[] | null {
  const distMap = new Map<number, number>();
  const prev = new Map<number, number>();
  const states = new Map<number, DirSeg>();
  // einfacher Binär-Heap
  const heap: [number, number][] = [];
  const push = (c: number, k: number) => { heap.push([c, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0]; const last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const vmax = opts.maxSpeed ?? 40;
  for (const s of starts) { const k = key(s); distMap.set(k, 0); states.set(k, s); push(0, k); }
  let goalKey = -1;
  let guard = 0;
  while (heap.length && guard++ < 200000) {
    const [c, k] = pop();
    if (c > (distMap.get(k) ?? Infinity)) continue;
    const ds = states.get(k)!;
    if (isGoal(ds)) { goalKey = k; break; }
    for (const nx of g.next(ds)) {
      if (opts.blocked?.(nx.seg)) continue;
      const seg = g.segments.get(nx.seg)!;
      const cost = c + seg.length / Math.min(vmax, seg.speedLimit) + (opts.penalty?.(nx.seg) ?? 0);
      const nk = key(nx);
      if (cost < (distMap.get(nk) ?? Infinity)) { distMap.set(nk, cost); prev.set(nk, k); states.set(nk, nx); push(cost, nk); }
    }
  }
  if (goalKey < 0) return null;
  const out: DirSeg[] = [];
  let k: number | undefined = goalKey;
  while (k !== undefined) { out.push(states.get(k)!); k = prev.get(k); }
  return out.reverse();
}
