/**
 * Stellwerk: verwaltet Reservierungen von Segmenten und Knoten (Weichen) sowie Signale.
 *
 * Prinzip (blockweise Fahrstraßensicherung):
 *  - Ein Zug darf nur in Segmente einfahren, die für ihn reserviert sind.
 *  - Reserviert wird abschnittsweise bis zum nächsten Signal bzw. bis zum Ziel (alles-oder-nichts).
 *  - Ohne Signale ist die gesamte Strecke bis zum Ziel ein Block.
 *  - Knoten werden mitreserviert, damit sich Fahrwege an Weichen/Kreuzungen nicht überschneiden.
 * Dadurch können Züge sich niemals gegenseitig durchfahren.
 */
import { Side, TrackGraph } from './TrackGraph';

export interface Signal { node: number; side: Side; kind: 'block' | 'path' }

export class Interlocking {
  segOwner = new Map<number, number>();
  nodeOwner = new Map<number, number>();
  signals = new Map<string, Signal>();

  constructor(private g: TrackGraph) {}

  static sigKey(node: number, side: Side) { return `${node}:${side}`; }
  signalAt(node: number, side: Side) { return this.signals.get(Interlocking.sigKey(node, side)); }
  toggleSignal(node: number, side: Side): boolean {
    const k = Interlocking.sigKey(node, side);
    if (this.signals.has(k)) { this.signals.delete(k); return false; }
    this.signals.set(k, { node, side, kind: 'block' });
    return true;
  }

  segFree(seg: number, train: number) { const o = this.segOwner.get(seg); return o === undefined || o === train; }
  nodeFree(node: number, train: number) { const o = this.nodeOwner.get(node); return o === undefined || o === train; }
  reserveSeg(seg: number, train: number) { this.segOwner.set(seg, train); }
  reserveNode(node: number, train: number) { this.nodeOwner.set(node, train); }
  releaseSeg(seg: number, train: number) { if (this.segOwner.get(seg) === train) this.segOwner.delete(seg); }
  releaseNode(node: number, train: number) { if (this.nodeOwner.get(node) === train) this.nodeOwner.delete(node); }
  releaseAll(train: number) {
    for (const [k, v] of [...this.segOwner]) if (v === train) this.segOwner.delete(k);
    for (const [k, v] of [...this.nodeOwner]) if (v === train) this.nodeOwner.delete(k);
  }

  /** Signalbegriff: frei (grün), wenn alle Ausfahrten frei sind oder der reservierende Zug noch vor dem Signal steht. */
  aspect(sig: Signal, headSegOf: (train: number) => number | undefined): 'green' | 'red' {
    for (const ex of this.g.exits(sig.node, sig.side)) {
      const o = this.segOwner.get(ex.seg);
      if (o === undefined) continue;
      // Zug hat Fahrstraße, ist aber noch nicht vorbeigefahren?
      const hs = headSegOf(o);
      if (hs === ex.seg) return 'red';
      const seg = this.g.segments.get(hs ?? -1);
      if (seg && (seg.a === sig.node || seg.b === sig.node)) continue; // nähert sich dem Signal
      return 'red';
    }
    return 'green';
  }

  serialize() { return [...this.signals.values()]; }
  load(sigs: Signal[]) { this.signals.clear(); for (const s of sigs) this.signals.set(Interlocking.sigKey(s.node, s.side), s); }
}
