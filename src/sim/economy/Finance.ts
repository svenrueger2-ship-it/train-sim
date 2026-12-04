/**
 * Unternehmensfinanzen mit Monatsbuchhaltung.
 * Jede Buchung hat eine Kategorie und optional Bezug zu Zug, Strecke, Ware.
 */
export type Category = 'transport' | 'construction' | 'vehicles' | 'vehicle_sales' | 'maintenance' | 'operating' | 'interest' | 'track_maintenance' | 'loan';

export const CATEGORY_NAMES: Record<Category, string> = {
  transport: 'Transporterlöse',
  construction: 'Baukosten',
  vehicles: 'Fahrzeugkauf',
  vehicle_sales: 'Fahrzeugverkauf',
  maintenance: 'Fahrzeugwartung',
  operating: 'Energie/Treibstoff',
  interest: 'Zinsen',
  track_maintenance: 'Streckenunterhalt',
  loan: 'Kredit',
};

export interface MonthLedger { key: string; cat: Partial<Record<Category, number>>; byTrain: Record<number, number>; byGood: Record<string, number>; byStation: Record<number, number> }

export class Finance {
  money: number;
  loan = 0;
  maxLoan = 5_000_000;
  interestRate = 0.05; // p.a.
  months: MonthLedger[] = [];
  current: MonthLedger;
  /** Sandbox: unbegrenztes Geld */
  unlimited = false;
  /** Einnahmen der letzten Lieferungen (für Tagesumsatz) */
  recentIncome: { t: number; v: number }[] = [];

  constructor(start: number, key: string) { this.money = start; this.current = Finance.empty(key); }
  static empty(key: string): MonthLedger { return { key, cat: {}, byTrain: {}, byGood: {}, byStation: {} }; }

  canAfford(cost: number) { return this.unlimited || this.money >= cost; }
  book(cat: Category, amount: number, ref?: { train?: number; good?: string; station?: number; t?: number }) {
    if (!(this.unlimited && amount < 0)) this.money += amount;
    this.current.cat[cat] = (this.current.cat[cat] ?? 0) + amount;
    if (ref?.train != null) this.current.byTrain[ref.train] = (this.current.byTrain[ref.train] ?? 0) + amount;
    if (ref?.good) this.current.byGood[ref.good] = (this.current.byGood[ref.good] ?? 0) + amount;
    if (ref?.station != null) this.current.byStation[ref.station] = (this.current.byStation[ref.station] ?? 0) + amount;
    if (amount > 0 && ref?.t != null) this.recentIncome.push({ t: ref.t, v: amount });
  }
  takeLoan(amount: number) {
    const a = Math.min(amount, this.maxLoan - this.loan); if (a <= 0) return 0;
    this.loan += a; this.money += a; return a;
  }
  repay(amount: number) {
    const a = Math.min(amount, this.loan, Math.max(0, this.money)); if (a <= 0) return 0;
    this.loan -= a; this.money -= a; return a;
  }
  monthEnd(nextKey: string) {
    if (this.loan > 0) this.book('interest', -this.loan * this.interestRate / 12);
    this.months.push(this.current);
    if (this.months.length > 36) this.months.shift();
    this.current = Finance.empty(nextKey);
  }
  profit(l: MonthLedger) { return Object.entries(l.cat).filter(([k]) => k !== 'loan').reduce((a, [, v]) => a + (v ?? 0), 0); }
  serialize() { return { m: this.money, l: this.loan, ms: this.months, c: this.current, u: this.unlimited }; }
  load(d: any) { this.money = d.m; this.loan = d.l; this.months = d.ms; this.current = d.c; this.unlimited = d.u; }
}
