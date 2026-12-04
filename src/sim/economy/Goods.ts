/**
 * Warenkatalog. Jede Ware hat eine Ladungsklasse, die bestimmt, welche Wagen sie transportieren können.
 * Neue Waren lassen sich hier (oder per Mod-JSON) ergänzen.
 */
export type CargoClass = 'bulk' | 'liquid' | 'timber' | 'piece' | 'container' | 'grid' | 'passenger';

export interface GoodDef {
  id: string;
  name: string;
  unit: string;
  cls: CargoClass;
  /** Grundpreis pro Einheit (Transportvergütung) */
  baseRate: number;
  /** Vergütung pro Einheit und km */
  perKm: number;
  /** Farbe für Warenstrom-Overlay und Ladungsdarstellung */
  color: string;
}

export const GOODS: Record<string, GoodDef> = {
  coal: { id: 'coal', name: 'Kohle', unit: 't', cls: 'bulk', baseRate: 38, perKm: 14, color: '#2b2b2e' },
  iron_ore: { id: 'iron_ore', name: 'Eisenerz', unit: 't', cls: 'bulk', baseRate: 44, perKm: 15, color: '#8a4a32' },
  copper: { id: 'copper', name: 'Kupfererz', unit: 't', cls: 'bulk', baseRate: 50, perKm: 16, color: '#3f8a7a' },
  bauxite: { id: 'bauxite', name: 'Bauxit', unit: 't', cls: 'bulk', baseRate: 46, perKm: 15, color: '#b5652c' },
  stone: { id: 'stone', name: 'Stein', unit: 't', cls: 'bulk', baseRate: 26, perKm: 10, color: '#9a978f' },
  sand: { id: 'sand', name: 'Sand', unit: 't', cls: 'bulk', baseRate: 22, perKm: 9, color: '#d8c38c' },
  grain: { id: 'grain', name: 'Getreide', unit: 't', cls: 'bulk', baseRate: 40, perKm: 14, color: '#d9b74a' },
  wood: { id: 'wood', name: 'Holz', unit: 't', cls: 'timber', baseRate: 36, perKm: 13, color: '#7a5532' },
  planks: { id: 'planks', name: 'Bretter', unit: 't', cls: 'timber', baseRate: 70, perKm: 20, color: '#c99a5b' },
  steel: { id: 'steel', name: 'Stahl', unit: 't', cls: 'piece', baseRate: 95, perKm: 26, color: '#7d8a99' },
  crude_oil: { id: 'crude_oil', name: 'Erdöl', unit: 't', cls: 'liquid', baseRate: 60, perKm: 18, color: '#141414' },
  fuel: { id: 'fuel', name: 'Benzin', unit: 't', cls: 'liquid', baseRate: 110, perKm: 28, color: '#e0a526' },
  machines: { id: 'machines', name: 'Maschinen', unit: 't', cls: 'container', baseRate: 190, perKm: 42, color: '#3a6fb0' },
  goods: { id: 'goods', name: 'Konsumgüter', unit: 't', cls: 'container', baseRate: 160, perKm: 38, color: '#b03a6f' },
  electricity: { id: 'electricity', name: 'Strom', unit: 'MWh', cls: 'grid', baseRate: 0, perKm: 0, color: '#ffd84a' },
};

export function goodName(id: string) { return GOODS[id]?.name ?? id; }
