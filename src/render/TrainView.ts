/**
 * Zugdarstellung: Jedes Fahrzeug wird über seine zwei Drehgestell-Drehpunkte auf dem Gleis positioniert
 * (realistisches Kurvenverhalten: Wagenkasten als Sehne, Drehgestelle tangential).
 */
import * as THREE from 'three';
import { Train } from '../sim/train/Train';
import { vehicleDef } from '../sim/train/Vehicles';
import { World } from '../sim/World';
import { createVehicleModel, VehicleModel } from './models/VehicleModels';
import { Particles } from './Particles';

const COUPLER = 0.8;

export class TrainView {
  group = new THREE.Group();
  private trains = new Map<number, { models: VehicleModel[]; train: Train; roll: number }>();
  private tmp = new THREE.Vector3();
  private glowLights: THREE.SpotLight[] = [];

  constructor(private world: World, private particles: Particles) {
    world.bus.on('trainAdded', (t) => this.add(t));
    world.bus.on('trainRemoved', (t) => this.remove(t.id));
    world.trains.forEach((t) => this.add(t));
  }

  private add(t: Train) {
    if (this.trains.has(t.id)) return;
    const models = t.vehicles.map((v) => createVehicleModel(v.def));
    models.forEach((m) => { m.root.userData.trainId = t.id; m.root.traverse((o) => (o.userData.trainId = t.id)); this.group.add(m.root); });
    this.trains.set(t.id, { models, train: t, roll: 0 });
  }
  private remove(id: number) {
    const e = this.trains.get(id); if (!e) return;
    e.models.forEach((m) => this.group.remove(m.root));
    this.trains.delete(id);
  }
  rebuild() { [...this.trains.keys()].forEach((k) => this.remove(k)); this.world.trains.forEach((t) => this.add(t)); }

  /** Position der Zugspitze + Fahrtrichtung (für Kamera) */
  headPose(id: number): { pos: THREE.Vector3; dir: THREE.Vector3 } | null {
    const t = this.world.trains.get(id); if (!t || !t.track.length) return null;
    // Führende Lok: bei Rückwärtsfahrt hinten
    const lead = t.reversed ? this.world.trainSys.length(t) - 4 : 4;
    const pb = this.world.trainSys.pointBehind(t, lead);
    const dir = new THREE.Vector3(pb.dir.x, pb.dir.y, pb.dir.z);
    if (t.reversed) dir.negate();
    return { pos: new THREE.Vector3(pb.p.x, pb.p.y, pb.p.z), dir };
  }

  /** Kameraposition an der Zugspitze (Führerstands-/Stirnansicht) */
  noseCam(id: number): { pos: THREE.Vector3; dir: THREE.Vector3 } | null {
    const t = this.world.trains.get(id); if (!t || !t.track.length) return null;
    const a = this.world.trainSys.pointBehind(t, 0.3), b = this.world.trainSys.pointBehind(t, 6);
    const dir = new THREE.Vector3(a.p.x - b.p.x, a.p.y - b.p.y, a.p.z - b.p.z).normalize();
    return { pos: new THREE.Vector3(a.p.x, a.p.y + (t.reversed ? 1.2 : 0), a.p.z).addScaledVector(dir, 2), dir };
  }

  update(dt: number, night: number, camPos: THREE.Vector3) {
    const sys = this.world.trainSys;
    for (const e of this.trains.values()) {
      const t = e.train; if (!t.track.length) continue;
      const order = t.reversed ? [...t.vehicles.keys()].reverse() : [...t.vehicles.keys()];
      let off = 0;
      const fwdSign = t.reversed ? -1 : 1;
      e.roll += t.v * dt;
      for (const vi of order) {
        const m = e.models[vi], v = t.vehicles[vi];
        const L = vehicleDef(v.def).length;
        const center = off + L / 2;
        const a = sys.pointBehind(t, center - m.bogieOffset), b = sys.pointBehind(t, center + m.bogieOffset);
        // a = vorderes Drehgestell (in Fahrtrichtung), b = hinteres
        const pa = new THREE.Vector3(a.p.x, a.p.y, a.p.z), pbv = new THREE.Vector3(b.p.x, b.p.y, b.p.z);
        const mid = pa.clone().add(pbv).multiplyScalar(0.5);
        const fwd = pa.clone().sub(pbv).normalize().multiplyScalar(fwdSign);
        m.root.position.copy(mid);
        // Orientierung: lokale +x → fwd
        const yaw = Math.atan2(-fwd.z, fwd.x); const pitch = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1));
        m.root.rotation.set(0, yaw, pitch, 'YZX');
        // Drehgestelle relativ zum Wagenkasten tangential ausrichten
        const dirA = new THREE.Vector3(a.dir.x, 0, a.dir.z).multiplyScalar(fwdSign), dirB = new THREE.Vector3(b.dir.x, 0, b.dir.z).multiplyScalar(fwdSign);
        const front = fwdSign > 0 ? 0 : 1;
        m.bogies[front].rotation.y = Math.atan2(-dirA.z, dirA.x) - yaw;
        m.bogies[1 - front].rotation.y = Math.atan2(-dirB.z, dirB.x) - yaw;
        // Räder drehen
        const ang = (e.roll / m.wheelRadius) * fwdSign;
        for (const w of m.wheels) w.rotation.y = -ang * (m.wheelRadius / ((w.geometry as THREE.CylinderGeometry).parameters?.radiusTop ?? m.wheelRadius));
        if (m.rods) m.rods.forEach((r, i) => { r.position.y = 0.82 + Math.sin(-ang + i * 1.57) * 0.28; r.position.x = (r.userData.x0 ??= r.position.x) + Math.cos(-ang + i * 1.57) * 0.28; });
        // Ladung
        const def = vehicleDef(v.def);
        if (def.kind === 'wagon') m.setCargo(v.cargo.amount / def.capacity, v.cargo.good);
        // Licht (Spitzenlicht vorne)
        for (const l of m.lights) {
          const isFront = (l.getWorldPosition(this.tmp).sub(mid).dot(fwd) > 0) === true;
          (l.material as THREE.MeshStandardMaterial).emissiveIntensity = isFront && vi === order[0] ? 0.6 + night * 8 : isFront ? 0 : (vi === order[order.length - 1] ? 0 : 0);
        }
        // Stromabnehmer
        m.pantographs.forEach((p, i) => (p.scale.y = THREE.MathUtils.lerp(p.scale.y, (i === 1) === (fwdSign > 0) ? 1 : 0.25, dt * 2)));
        // Rauch / Abgas
        if (m.exhaust && camPos.distanceTo(mid) < 1500) {
          const def2 = vehicleDef(v.def);
          const isSteam = def2.kind === 'loco' && def2.traction === 'steam';
          const rate = isSteam ? 6 + t.smoke * 30 : t.smoke * 18 + (t.v < 0.1 ? 0.4 : 0);
          if (Math.random() < rate * dt) {
            const wp = m.exhaust.clone(); m.root.localToWorld(wp);
            const vel = new THREE.Vector3((Math.random() - 0.5) * 0.6, isSteam ? 4 + t.smoke * 3 : 2.5 + t.smoke * 4, (Math.random() - 0.5) * 0.6);
            vel.addScaledVector(fwd, -t.v * 0.2);
            const c = isSteam ? new THREE.Color(0.75, 0.75, 0.75) : new THREE.Color(0.18, 0.18, 0.2);
            this.particles.emit(wp, vel, { life: isSteam ? 5 : 3.2, size: isSteam ? 2.2 : 1.1, grow: isSteam ? 2.4 : 1.6, color: c, alpha: isSteam ? 0.65 : 0.25 + t.smoke * 0.45 });
          }
        }
        off += L + COUPLER;
      }
    }
  }

  pickTrain(obj: THREE.Object3D | null): number | null {
    while (obj) { if (obj.userData.trainId != null) return obj.userData.trainId; obj = obj.parent; }
    return null;
  }
}
