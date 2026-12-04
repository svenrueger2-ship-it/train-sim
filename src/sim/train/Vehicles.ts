/**
 * Fahrzeugkatalog (fiktive, an reale Vorbilder angelehnte Baureihen).
 * Alle Werte in SI-Einheiten: kW, kN, t, m/s.
 */
import { CargoClass } from '../economy/Goods';

export type Traction = 'steam' | 'diesel' | 'electric';

export interface LocoDef {
  id: string; name: string; kind: 'loco'; traction: Traction;
  power: number; // kW
  tractiveEffort: number; // kN (Anfahrzugkraft)
  mass: number; // t
  maxSpeed: number; // m/s
  length: number; // m
  price: number; maintenance: number; // € / Jahr
  energyPerKm: number; // € pro km bei Volllast
  brake: number; // m/s² Betriebsbremsung
  year: number; color: string; accent: string;
  model: 'diesel_freight' | 'electric' | 'steam' | 'shunter';
}
export interface WagonDef {
  id: string; name: string; kind: 'wagon'; cls: CargoClass;
  capacity: number; mass: number; length: number; maxSpeed: number;
  price: number; maintenance: number; color: string;
  model: 'hopper' | 'flat_timber' | 'tank' | 'box' | 'flat';
}
export type VehicleDef = LocoDef | WagonDef;

export const LOCOS: Record<string, LocoDef> = {
  diesel_dl2000: {
    id: 'diesel_dl2000', name: 'DL 2000 „Ruhrpott“ (Diesel)', kind: 'loco', traction: 'diesel', power: 2200, tractiveEffort: 360, mass: 120,
    maxSpeed: 120 / 3.6, length: 21.3, price: 950_000, maintenance: 62_000, energyPerKm: 9.5, brake: 0.55, year: 1960,
    color: '#c8381e', accent: '#e8e2d0', model: 'diesel_freight',
  },
  electric_el6: {
    id: 'electric_el6', name: 'EL 6 „Rheingold“ (Elektro)', kind: 'loco', traction: 'electric', power: 6400, tractiveEffort: 300, mass: 87,
    maxSpeed: 160 / 3.6, length: 19.6, price: 1_650_000, maintenance: 48_000, energyPerKm: 6.0, brake: 0.6, year: 1970,
    color: '#1f5fa8', accent: '#f1f1f1', model: 'electric',
  },
  steam_k44: {
    id: 'steam_k44', name: 'K 44 (Dampf, Güterzug)', kind: 'loco', traction: 'steam', power: 1400, tractiveEffort: 280, mass: 165,
    maxSpeed: 80 / 3.6, length: 23, price: 520_000, maintenance: 90_000, energyPerKm: 14, brake: 0.45, year: 1930,
    color: '#1a1a1a', accent: '#b8291c', model: 'steam',
  },
  shunter_r8: {
    id: 'shunter_r8', name: 'R 8 (Rangierlok)', kind: 'loco', traction: 'diesel', power: 650, tractiveEffort: 190, mass: 60,
    maxSpeed: 60 / 3.6, length: 11, price: 300_000, maintenance: 22_000, energyPerKm: 4, brake: 0.6, year: 1955,
    color: '#e3b11a', accent: '#222222', model: 'shunter',
  },
};

export const WAGONS: Record<string, WagonDef> = {
  hopper: { id: 'hopper', name: 'Schüttgutwagen (Kohle/Erz)', kind: 'wagon', cls: 'bulk', capacity: 60, mass: 23, length: 13.5, maxSpeed: 100 / 3.6, price: 62_000, maintenance: 3_000, color: '#5a4636', model: 'hopper' },
  timber: { id: 'timber', name: 'Rungenwagen (Holz)', kind: 'wagon', cls: 'timber', capacity: 50, mass: 22, length: 15, maxSpeed: 100 / 3.6, price: 54_000, maintenance: 2_600, color: '#4a4a4a', model: 'flat_timber' },
  tank: { id: 'tank', name: 'Kesselwagen', kind: 'wagon', cls: 'liquid', capacity: 55, mass: 24, length: 14, maxSpeed: 100 / 3.6, price: 70_000, maintenance: 3_200, color: '#2e3138', model: 'tank' },
  box: { id: 'box', name: 'Gedeckter Güterwagen', kind: 'wagon', cls: 'container', capacity: 40, mass: 25, length: 16, maxSpeed: 120 / 3.6, price: 66_000, maintenance: 2_800, color: '#7a2d22', model: 'box' },
  flat: { id: 'flat', name: 'Flachwagen (Stahl)', kind: 'wagon', cls: 'piece', capacity: 55, mass: 21, length: 15, maxSpeed: 100 / 3.6, price: 52_000, maintenance: 2_400, color: '#3d4a3a', model: 'flat' },
};

export function vehicleDef(id: string): VehicleDef { return LOCOS[id] ?? WAGONS[id]; }
