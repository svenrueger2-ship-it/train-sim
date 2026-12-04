/**
 * Physisches Lager: Waren existieren nur hier, in Wagen oder im Produktionsprozess.
 * Nichts entsteht oder verschwindet außerhalb klar definierter Übergänge.
 */
export class Storage {
  amounts: Record<string, number> = {};
  constructor(public capacity: Record<string, number> = {}) {}
  get(g: string) { return this.amounts[g] ?? 0; }
  cap(g: string) { return this.capacity[g] ?? 0; }
  free(g: string) { return Math.max(0, this.cap(g) - this.get(g)); }
  /** Legt bis zu `amount` ab, gibt tatsächlich eingelagerte Menge zurück. */
  put(g: string, amount: number): number {
    const a = Math.min(amount, this.free(g));
    if (a > 0) this.amounts[g] = this.get(g) + a;
    return a;
  }
  /** Entnimmt bis zu `amount`, gibt tatsächlich entnommene Menge zurück. */
  take(g: string, amount: number): number {
    const a = Math.min(amount, this.get(g));
    if (a > 0) this.amounts[g] = this.get(g) - a;
    return a;
  }
  total() { return Object.values(this.amounts).reduce((a, b) => a + b, 0); }
  goods() { return Object.keys(this.capacity); }
  serialize() { return { a: this.amounts, c: this.capacity }; }
  static from(d: { a: Record<string, number>; c: Record<string, number> }) { const s = new Storage(d.c); s.amounts = { ...d.a }; return s; }
}
