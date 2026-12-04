/**
 * Datengetriebene Industrie-Definitionen (Produktionsketten).
 * Rezept: pro Zyklus werden `inputs` verbraucht und `outputs` erzeugt.
 * Rohstoffbetriebe haben keine Inputs. Rate in Zyklen pro Spieltag.
 */
export interface Recipe { inputs: Record<string, number>; outputs: Record<string, number> }

export interface IndustryType {
  id: string;
  name: string;
  recipe: Recipe;
  /** Zyklen pro Spieltag bei 100 % Auslastung (Grundstufe) */
  cyclesPerDay: number;
  /** Lagerkapazität je Ware (Vielfaches eines Zyklus) */
  storageDays: number;
  workers: number;
  /** Betriebskosten pro Monat (nur relevant, wenn im Besitz des Spielers) */
  opCost: number;
  /** Strombedarf in MWh pro Zyklus */
  power: number;
  buildCost: number;
  footprint: { l: number; w: number };
  model: 'coal_mine' | 'power_plant' | 'iron_mine' | 'steel_mill' | 'forest' | 'sawmill' | 'machine_factory';
}

export const INDUSTRY_TYPES: Record<string, IndustryType> = {
  coal_mine: {
    id: 'coal_mine', name: 'Kohlebergwerk', recipe: { inputs: {}, outputs: { coal: 10 } },
    cyclesPerDay: 3.2, storageDays: 14, workers: 120, opCost: 18000, power: 0, buildCost: 1_400_000,
    footprint: { l: 110, w: 80 }, model: 'coal_mine',
  },
  power_plant: {
    id: 'power_plant', name: 'Kohlekraftwerk', recipe: { inputs: { coal: 10 }, outputs: { electricity: 24 } },
    cyclesPerDay: 5, storageDays: 12, workers: 80, opCost: 25000, power: 0, buildCost: 3_200_000,
    footprint: { l: 150, w: 110 }, model: 'power_plant',
  },
  iron_mine: {
    id: 'iron_mine', name: 'Eisenerzmine', recipe: { inputs: {}, outputs: { iron_ore: 10 } },
    cyclesPerDay: 2.6, storageDays: 14, workers: 110, opCost: 17000, power: 0, buildCost: 1_300_000,
    footprint: { l: 110, w: 80 }, model: 'iron_mine',
  },
  steel_mill: {
    id: 'steel_mill', name: 'Stahlwerk', recipe: { inputs: { iron_ore: 10, coal: 5 }, outputs: { steel: 8 } },
    cyclesPerDay: 3, storageDays: 10, workers: 300, opCost: 42000, power: 6, buildCost: 4_500_000,
    footprint: { l: 170, w: 110 }, model: 'steel_mill',
  },
  forest: {
    id: 'forest', name: 'Forstbetrieb', recipe: { inputs: {}, outputs: { wood: 10 } },
    cyclesPerDay: 2.4, storageDays: 14, workers: 40, opCost: 9000, power: 0, buildCost: 600_000,
    footprint: { l: 90, w: 70 }, model: 'forest',
  },
  sawmill: {
    id: 'sawmill', name: 'Sägewerk', recipe: { inputs: { wood: 10 }, outputs: { planks: 7 } },
    cyclesPerDay: 3, storageDays: 10, workers: 70, opCost: 15000, power: 2, buildCost: 1_200_000,
    footprint: { l: 110, w: 80 }, model: 'sawmill',
  },
  machine_factory: {
    id: 'machine_factory', name: 'Maschinenfabrik', recipe: { inputs: { steel: 8 }, outputs: { machines: 4 } },
    cyclesPerDay: 2.5, storageDays: 10, workers: 260, opCost: 38000, power: 5, buildCost: 3_800_000,
    footprint: { l: 140, w: 100 }, model: 'machine_factory',
  },
};
