declare const process: { exit(c: number): void };
/** Headless-Integrationstest der Simulation: Kohle muss real vom Bergwerk ins Kraftwerk gelangen. */
import { World } from '../src/sim/World';
import { createScenario } from '../src/sim/Scenario';
import { TRACK_SPECS } from '../src/sim/rail/TrackGraph';

let failed = 0;
const check = (c: boolean, msg: string) => { console.log(`${c ? '✔' : '✘'} ${msg}`); if (!c) failed++; };

const w = new World(1234, 'career');
const sc = createScenario(w);
check(!!sc.sw && !!sc.se, 'Bahnhöfe gebaut');
check(!!sc.t1 && !!sc.t2, 'Zwei Züge eingesetzt');
for (const s of w.graph.segments.values()) if (s.minRadius < 60) console.log('  enger Radius', s.id, s.minRadius.toFixed(1));
check([...w.graph.segments.values()].every((s) => s.minRadius >= 60), 'Alle Radien ≥ 60 m');

const plant = sc.plant, mine = sc.mine;
let maxV = 0, collisions = 0;
const states = new Set<string>();
const sim = (seconds: number) => {
  const n = Math.round(seconds * 30);
  for (let i = 0; i < n; i++) {
    w.step();
    for (const t of w.trains.values()) { maxV = Math.max(maxV, t.v); states.add(t.state); }
    // Kollisionsprüfung: keine zwei Züge auf demselben Segment
    const occ = new Map<number, number>();
    for (const t of w.trains.values()) {
      const tail = w.trainSys.locate(t, w.trainSys.length(t));
      for (let k = tail.idx; k <= t.cur; k++) { const s = t.track[k].seg; if (occ.has(s) && occ.get(s) !== t.id) collisions++; occ.set(s, t.id); }
    }
  }
};
sim(60 * 12);
const delivered = w.totalDelivered;
console.log(`  Zeit: ${w.dateString()}  Lieferungen: ${w.deliveries.length}  Kohle geliefert: ${delivered.toFixed(0)} t  vmax: ${(maxV * 3.6).toFixed(0)} km/h`);
console.log(`  Zustände: ${[...states].join(', ')}`);
for (const t of w.trains.values()) console.log(`  ${t.name}: ${t.state} trips=${t.stats.trips} rev=${t.stats.revenue.toFixed(0)} odo=${(t.odometer / 1000).toFixed(1)}km`);
console.log(`  Kraftwerk Kohle-Lager: ${plant.input.get('coal').toFixed(0)} t, verbraucht (Monat): ${(plant.month.consumed.coal ?? 0).toFixed(0)}, Strom erzeugt gesamt: ${w.grid.produced.toFixed(0)} MWh`);
console.log(`  Geld: ${w.finance.money.toFixed(0)}`);
check(delivered > 300, 'Kohle wurde zum Kraftwerk geliefert');
check(w.grid.produced > 50, 'Kraftwerk erzeugt Strom aus Kohle');
check(collisions === 0, 'Keine Zugkollisionen');
check(maxV > 12, 'Züge erreichen Streckengeschwindigkeit');
check([...w.trains.values()].every((t) => t.stats.trips >= 2), 'Beide Züge pendeln');

// Massenerhaltung: Kohle im System
const coalStations = [...w.stations.values()].reduce((a, s) => a + s.storage.get('coal'), 0);
const coalTrains = [...w.trains.values()].reduce((a, t) => a + t.vehicles.reduce((b, v) => b + (v.cargo.good === 'coal' ? v.cargo.amount : 0), 0), 0);
console.log(`  Kohle: Bahnhöfe ${coalStations.toFixed(0)} t, Züge ${coalTrains.toFixed(0)} t, Mine ${mine.output.get('coal').toFixed(0)} t`);

// Gleisbau-Test: Abzweig von bestehender Strecke
const seg = [...w.graph.segments.values()].find((s) => s.stationId == null && s.length > 200)!;
const plan = w.planTrack({ kind: 'segment', seg: seg.id, s: seg.length / 2 }, { kind: 'free', pos: { x: seg.posAt(seg.length / 2).x + 300, y: 0, z: seg.posAt(seg.length / 2).z + 250 } }, TRACK_SPECS.standard);
console.log(`  Plan: valid=${plan.valid} ${plan.reason ?? ''} L=${plan.length.toFixed(0)} R=${plan.minRadius.toFixed(0)} cost=${plan.cost}`);

// Speichern/Laden
const json = JSON.stringify(w.serialize());
const w2 = World.load(JSON.parse(json));
check(w2.trains.size === 2 && w2.graph.segments.size === w.graph.segments.size, `Speichern/Laden (${(json.length / 1024).toFixed(0)} KB)`);
for (let i = 0; i < 30 * 120; i++) w2.step();
check(w2.deliveries.length > 0 || [...w2.trains.values()].some((t) => t.odometer > 100), 'Geladenes Spiel läuft weiter');

// ---- Neue Lieferkette per Gleisbau-API: Eisenerzmine → Stahlwerk (inkl. Wenden am Kopfbahnhof)
{
  const ore = [...w.industries.values()].find((i) => i.typeId === 'iron_mine')!;
  const mill = [...w.industries.values()].find((i) => i.typeId === 'steel_mill')!;
  const dx = mill.pos.x - ore.pos.x, dz = mill.pos.z - ore.pos.z; const ang = Math.atan2(dz, dx);
  const L = Math.hypot(dx, dz);
  const ux = dx / L, uz = dz / L;
  const stA = w.buildStation({ x: ore.pos.x + ux * 150 + uz * 30, y: 0, z: ore.pos.z + uz * 150 - ux * 30 }, ang, 1, 160);
  const stB = w.buildStation({ x: mill.pos.x - ux * 160 + uz * 30, y: 0, z: mill.pos.z - uz * 160 - ux * 30 }, ang, 1, 160);
  check(!!stA && !!stB, 'Bahnhöfe an Erzmine und Stahlwerk gebaut');
  if (stA && stB) {
    check(stA.industries.includes(ore.id) && stB.industries.includes(mill.id), 'Industrien im Einzugsbereich verknüpft');
    const segA = w.graph.segments.get(stA.platformSegs[0])!, segB = w.graph.segments.get(stB.platformSegs[0])!;
    let cur: any = { kind: 'node', node: segA.b };
    const target = w.graph.nodes.get(segB.a)!;
    const startP = w.graph.nodes.get(segA.b)!.pos;
    const n = Math.ceil(Math.hypot(target.pos.x - startP.x, target.pos.z - startP.z) / 250);
    let ok = true;
    for (let k = 1; k <= n; k++) {
      const end: any = k === n ? { kind: 'node', node: target.id } : { kind: 'free', pos: { x: startP.x + (target.pos.x - startP.x) * k / n, y: 0, z: startP.z + (target.pos.z - startP.z) * k / n } };
      const plan = w.planTrack(cur, end, TRACK_SPECS.standard);
      if (!plan.valid) { console.log('  Plan ungültig:', plan.reason); ok = false; break; }
      const r = w.buildTrack(plan, TRACK_SPECS.standard); if (!r) { ok = false; break; }
      cur = { kind: 'node', node: r.endNode };
    }
    check(ok, `Strecke Erzmine → Stahlwerk gebaut (${n} Abschnitte)`);
    const t = w.buyTrain('diesel_dl2000', Array(5).fill('hopper'), stA.id, [
      { station: stA.id, unload: false, load: 'full', good: 'iron_ore', wait: 0 }, { station: stB.id, unload: true, load: 'none', wait: 0 }]);
    check(!!t, 'Erzzug gekauft');
    for (let i = 0; i < 30 * 600; i++) w.step();
    const ironDelivered = w.deliveries.filter((d) => d.good === 'iron_ore').reduce((a, d) => a + d.amount, 0);
    console.log(`  Erz geliefert: ${ironDelivered.toFixed(0)} t, Stahlwerk Erzlager ${mill.input.get('iron_ore').toFixed(0)} t, Stahl produziert ${(mill.output.get('steel') + (mill.month.produced.steel ?? 0)).toFixed(0)} t, Zug: ${t?.state} Fahrten ${t?.stats.trips}`);
    check(ironDelivered > 100, 'Eisenerz wurde ans Stahlwerk geliefert (mit Wenden)');
    check((t?.stats.trips ?? 0) >= 3, 'Erzzug pendelt (Richtungswechsel funktioniert)');
  }
}

if (failed) { console.log(`\n${failed} Test(s) fehlgeschlagen`); process.exit(1); } else console.log('\nAlle Tests bestanden.');
