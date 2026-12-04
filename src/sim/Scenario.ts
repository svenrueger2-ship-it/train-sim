/**
 * Startszenario: Kohlebergwerk → Kraftwerk mit eingleisiger Strecke, Kreuzungsbahnhof (Ausweiche)
 * und Signalen. Zwei Diesel-Güterzüge pendeln automatisch. Weitere Industrien warten auf Anschluss.
 */
import { Vec3 } from '../core/math';
import { Side, TRACK_SPECS, TrackGraph } from './rail/TrackGraph';
import { straightSegmentStructures, STRUCT_STEP } from './rail/TrackBuilder';
import { World } from './World';

export function createScenario(world: World, opts: { withNetwork?: boolean } = {}) {
  const T = world.terrain;
  // Städte
  world.addTown('Neustadt', { x: 330, y: 0, z: 470 }, 2600);
  world.addTown('Bergheim', { x: -380, y: 0, z: -330 }, 1300);
  world.addTown('Seedorf', { x: -560, y: 0, z: 760 }, 900);
  world.addTown('Flussheim', { x: 600, y: 0, z: -200 }, 1500);

  const Z = 150;
  // Industrien
  const mine = world.buildIndustry('coal_mine', { x: -560, y: 0, z: Z + 115 }, 0, 'world', true)!;
  const plant = world.buildIndustry('power_plant', { x: 350, y: 0, z: Z + 125 }, 0, 'world', true)!;
  world.buildIndustry('iron_mine', { x: -120, y: 0, z: -560 }, 0.4, 'world', true);
  world.buildIndustry('steel_mill', { x: 560, y: 0, z: 760 }, -0.3, 'world', true);
  world.buildIndustry('forest', { x: -980, y: 0, z: 200 }, 0.2, 'world', true);
  world.buildIndustry('sawmill', { x: -150, y: 0, z: 650 }, 0, 'world', true);
  world.buildIndustry('machine_factory', { x: 120, y: 0, z: 860 }, 0.1, 'world', true);
  mine.output.put('coal', 280);

  if (opts.withNetwork === false) return { mine, plant };

  // Bahnhöfe (2 Gleise, 180 m)
  const sw = world.buildStation({ x: -520, y: 0, z: Z }, 0, 2, 180, 'Zeche Glückauf Gbf', true)!;
  const se = world.buildStation({ x: 330, y: 0, z: Z }, 0, 2, 180, 'Kraftwerk Ost Gbf', true)!;

  // Streckenhöhe: Mittel der Bahnhöfe, Gelände wird planiert
  const g = world.graph;
  const spec = TRACK_SPECS.standard;
  const node = (x: number, z: number, y: number) => g.addNode({ x, y, z }, { x: 1, y: 0, z: 0 });
  const endNode = (segId: number, east: boolean) => { const s = g.segments.get(segId)!; return east ? s.b : s.a; };
  const yW = sw.pos.y + 0.55, yE = se.pos.y + 0.55;
  const yAt = (x: number) => yW + (yE - yW) * ((x - (-430)) / (240 - (-430)));
  const link = (a: number, sa: Side, b: number, sb: Side) => {
    const s = g.connect(a, sa, b, sb, spec);
    s.structures = straightSegmentStructures(s, T);
    T.gradeAlong(s.sample(STRUCT_STEP).map((p, i) => ({ p: p.p, skip: s.structures[i] !== 'ground' })), 6, 9, true);
    return s;
  };
  // Westkopf: zwei Bahnsteiggleise → Einfahrweiche J1
  const J1 = node(-370, Z, yAt(-370));
  link(endNode(sw.platformSegs[0], true), 1, J1.id, -1);
  link(endNode(sw.platformSegs[1], true), 1, J1.id, -1);
  // Kreuzungsbahnhof (Ausweiche) in der Streckenmitte
  const A = node(-120, Z, yAt(-120));
  link(J1.id, 1, A.id, -1);
  const Ua = node(-60, Z - 2.5, yAt(-60)), Ub = node(40, Z - 2.5, yAt(40));
  const La = node(-60, Z + 2.5, yAt(-60)), Lb = node(40, Z + 2.5, yAt(40));
  const B = node(100, Z, yAt(100));
  link(A.id, 1, Ua.id, -1); link(A.id, 1, La.id, -1);
  link(Ua.id, 1, Ub.id, -1); link(La.id, 1, Lb.id, -1);
  link(Ub.id, 1, B.id, -1); link(Lb.id, 1, B.id, -1);
  // Ostkopf
  const J2 = node(180, Z, yAt(180));
  link(B.id, 1, J2.id, -1);
  link(J2.id, 1, endNode(se.platformSegs[0], false), -1);
  link(J2.id, 1, endNode(se.platformSegs[1], false), -1);
  // Ausfahrsignale der Ausweiche (beide Richtungen)
  world.lock.toggleSignal(Ub.id, 1); world.lock.toggleSignal(Lb.id, 1);
  world.lock.toggleSignal(Ua.id, -1); world.lock.toggleSignal(La.id, -1);

  // Züge: Diesellok + 6 Schüttgutwagen, Pendel Bergwerk ↔ Kraftwerk
  const orders = [
    { station: sw.id, unload: false, load: 'full' as const, wait: 0 },
    { station: se.id, unload: true, load: 'none' as const, wait: 0 },
  ];
  const consist = Array(6).fill('hopper');
  const t1 = world.buyTrain('diesel_dl2000', consist, sw.id, orders.map((o) => ({ ...o })), 'Kohlezug 001');
  const t2 = world.buyTrain('diesel_dl2000', consist, se.id, orders.map((o) => ({ ...o })), 'Kohlezug 002');
  // Startkosten der Szenariofahrzeuge nicht berechnen
  world.finance.current = { ...world.finance.current, cat: {} };
  world.finance.money = world.mode === 'sandbox' ? 1e9 : world.mode === 'realism' ? 2_500_000 : 6_000_000;
  world.message('Willkommen! Zwei Kohlezüge versorgen das Kraftwerk. Baue dein Netz weiter aus.', 'good');
  return { mine, plant, sw, se, t1, t2 };
}

export type { Vec3 };
