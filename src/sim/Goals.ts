/** Kampagnen-Ziele: einfache, prüfbare Bedingungen auf dem Simulationszustand. */
import { World } from './World';

export interface Goal { id: string; text: string; check: (w: World) => number; done?: boolean }

export class Goals {
  list: Goal[];
  onDone: (g: Goal) => void = () => {};
  constructor(private w: World) {
    const delivered = (good: string) => w.deliveries.filter((d) => d.good === good).reduce((a, d) => a + d.amount, 0);
    const stationsWith = (good: string) => [...w.stations.values()].filter((s) => s.industries.some((i) => w.industries.get(i)?.produces(good))).length;
    this.list = [
      { id: 'coal', text: 'Liefere 10.000 t Kohle an Kraftwerke', check: () => Math.min(1, w.totalDelivered / 10000) },
      { id: 'ore', text: 'Schließe die Eisenerzmine per Bahnhof an', check: () => (stationsWith('iron_ore') > 0 ? 1 : 0) },
      { id: 'steel', text: 'Beliefere das Stahlwerk mit Eisenerz', check: () => Math.min(1, delivered('iron_ore') / 1000) },
      { id: 'trains', text: 'Betreibe 5 Züge gleichzeitig', check: () => Math.min(1, w.trains.size / 5) },
      { id: 'town', text: 'Lass Neustadt auf 3.500 Einwohner wachsen', check: () => { const t = [...w.towns.values()].find((x) => x.name === 'Neustadt'); return t ? Math.min(1, t.population / 3500) : 0; } },
      { id: 'money', text: 'Erreiche ein Firmenvermögen von 15 Mio. €', check: () => Math.min(1, Math.max(0, (w.finance.money - w.finance.loan) / 15e6)) },
    ];
  }
  update() {
    for (const g of this.list) if (!g.done && g.check(this.w) >= 1) { g.done = true; this.w.message(`🏆 Ziel erreicht: ${g.text}`, 'good'); this.onDone(g); }
  }
}
