/**
 * Szene, Himmel, Licht, Tag-Nacht-Zyklus, Jahreszeiten, Wetter und Nebel.
 */
import * as THREE from 'three';
import { gfx } from '../platform/Platform';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

export type Weather = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog';

export class SceneRenderer {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: Sky;
  /** 0..1 Tageszeit (0.5 = Mittag) */
  timeOfDay = 0.38;
  dayLength = 480; // Sekunden Echtzeit-Simulation pro Tag-Nacht-Zyklus
  weather: Weather = 'clear';
  private weatherTarget = { fog: 0.00018, cloud: 0 };
  private weatherCur = { fog: 0.00018, cloud: 0 };
  /** Nachtfaktor 0 (Tag) .. 1 (Nacht) für Gebäudebeleuchtung */
  night = 0;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envTimer = 0;
  private precip: THREE.Points;
  private precipVel: Float32Array;
  snowCover = 0; // 0..1 (Winter)

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: gfx.antialias, powerPreference: 'high-performance', logarithmicDepthBuffer: false });
    this.renderer.setPixelRatio(gfx.pixelRatio);
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = gfx.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.55;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.5, 9000);
    this.scene.fog = new THREE.FogExp2(0xb8c8d8, 0.00018);

    this.sky = new Sky();
    this.sky.scale.setScalar(8000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 6; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
    this.scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x4a5a32, 0.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2dd, 3.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(gfx.shadowMap, gfx.shadowMap);
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -380; sc.right = 380; sc.top = 380; sc.bottom = -380; sc.near = 10; sc.far = 2400;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    // Niederschlag
    const N = 9000;
    const pos = new Float32Array(N * 3); this.precipVel = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * 500; pos[i * 3 + 1] = Math.random() * 260; pos[i * 3 + 2] = (Math.random() - 0.5) * 500; this.precipVel[i] = 0.7 + Math.random() * 0.6; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.precip = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xaabbcc, size: 0.5, transparent: true, opacity: 0.6, depthWrite: false }));
    this.precip.frustumCulled = false; this.precip.visible = false;
    this.scene.add(this.precip);

    window.addEventListener('resize', () => this.resize(container));
  }

  resize(container: HTMLElement) {
    this.camera.aspect = container.clientWidth / container.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(container.clientWidth, container.clientHeight);
  }

  setWeather(w: Weather) {
    this.weather = w;
    const t = { clear: { fog: 0.00018, cloud: 0 }, cloudy: { fog: 0.0003, cloud: 0.5 }, rain: { fog: 0.0008, cloud: 0.85 }, snow: { fog: 0.0009, cloud: 0.8 }, fog: { fog: 0.0032, cloud: 0.6 } }[w];
    this.weatherTarget = t;
    const m = this.precip.material as THREE.PointsMaterial;
    if (w === 'rain') { m.color.set(0x9fb0c4); m.size = 0.35; m.opacity = 0.55; }
    if (w === 'snow') { m.color.set(0xffffff); m.size = 0.9; m.opacity = 0.9; }
    this.precip.visible = w === 'rain' || w === 'snow';
  }

  /** dt: Echtzeit-Sekunden * Zeitraffer, focus: Kamerafokus für Schattenkamera */
  private lastEnvElev = 99;
  update(dt: number, focus: THREE.Vector3, camDist: number, yearPhase: number, realDt = dt) {
    this.timeOfDay = (this.timeOfDay + dt / this.dayLength) % 1;
    const k = Math.min(1, dt * 0.15);
    this.weatherCur.fog += (this.weatherTarget.fog - this.weatherCur.fog) * k;
    this.weatherCur.cloud += (this.weatherTarget.cloud - this.weatherCur.cloud) * k;
    // Sonnenstand: Höhe abhängig von Tageszeit und Jahreszeit
    const season = Math.cos((yearPhase - 0.47) * Math.PI * 2); // 1 = Sommer
    const ang = (this.timeOfDay - 0.25) * Math.PI * 2; // 0.25 = Aufgang
    const maxElev = 0.75 + 0.3 * season;
    const elev = Math.sin(ang) * maxElev;
    const az = ang + Math.PI * 0.15;
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev) * 0.6 + 0.4).normalize();
    const sunUp = THREE.MathUtils.smoothstep(dir.y, -0.08, 0.12);
    this.night = 1 - THREE.MathUtils.smoothstep(dir.y, -0.12, 0.08);
    const cloud = this.weatherCur.cloud;
    // Lichtfarben
    const warm = 1 - THREE.MathUtils.smoothstep(dir.y, 0.02, 0.35);
    this.sun.color.setRGB(1, 0.93 - warm * 0.35, 0.84 - warm * 0.55);
    this.sun.intensity = 3.4 * sunUp * (1 - cloud * 0.75);
    const lightDir = dir.y > 0 ? dir : new THREE.Vector3(-dir.x, 0.35, -dir.z).normalize(); // Mondlicht
    const D = 900;
    this.sun.position.copy(focus).addScaledVector(lightDir, D);
    this.sun.target.position.copy(focus);
    // Schattenbereich mit Zoom skalieren
    const ext = THREE.MathUtils.clamp(camDist * 1.1, 120, 700);
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    if (Math.abs(sc.right - ext) > 10) { sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.updateProjectionMatrix(); }
    this.sun.castShadow = sunUp > 0.05;
    const nightAmb = 0.12;
    this.hemi.intensity = (nightAmb + 0.95 * sunUp) * (1 - cloud * 0.3);
    this.hemi.color.setRGB(0.75 + 0.1 * sunUp, 0.85, 1).lerp(new THREE.Color(0.25, 0.32, 0.55), this.night * 0.8);
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(dir);
    u.rayleigh.value = 1.6 + cloud * 2 + warm * 0.8;
    u.turbidity.value = 6 + cloud * 12;
    this.renderer.toneMappingExposure = 0.5 + 0.12 * this.night;
    // Nebel
    const fog = this.scene.fog as THREE.FogExp2;
    fog.density = this.weatherCur.fog;
    const dayFog = new THREE.Color(0xbfd0e0).lerp(new THREE.Color(0x9aa3ab), cloud).lerp(new THREE.Color(0xe0b48a), warm * sunUp * 0.5);
    fog.color.copy(dayFog).lerp(new THREE.Color(0x0b1020), this.night);
    // Umgebungsreflexionen gelegentlich aktualisieren
    this.envTimer -= realDt;
    if (this.envTimer <= 0 || Math.abs(dir.y - this.lastEnvElev) > 0.15) {
      this.lastEnvElev = dir.y;
      this.envTimer = 6;
      this.sky.position.set(0, 0, 0);
      const old = this.envRT;
      const skyScene = new THREE.Scene(); const skyClone = this.sky; this.scene.remove(skyClone); skyScene.add(skyClone);
      this.envRT = this.pmrem.fromScene(skyScene, 0, 1, 10000);
      skyScene.remove(skyClone); this.scene.add(skyClone);
      this.scene.environment = this.envRT.texture;
      (this.scene as any).environmentIntensity = 0.35 + 0.65 * sunUp;
      old?.dispose();
    }
    this.sky.position.copy(this.camera.position);
    // Niederschlag um die Kamera
    if (this.precip.visible) {
      const p = this.precip.geometry.attributes.position as THREE.BufferAttribute; const a = p.array as Float32Array;
      const sp = this.weather === 'rain' ? 70 : 9;
      const c = this.camera.position;
      for (let i = 0; i < this.precipVel.length; i++) {
        a[i * 3 + 1] -= sp * this.precipVel[i] * Math.min(dt, 0.1);
        if (this.weather === 'snow') a[i * 3] += Math.sin(a[i * 3 + 1] * 0.1 + i) * 0.05;
        if (a[i * 3 + 1] < c.y - 120) { a[i * 3] = c.x + (Math.random() - 0.5) * 500; a[i * 3 + 1] = c.y + 100 + Math.random() * 60; a[i * 3 + 2] = c.z + (Math.random() - 0.5) * 500; }
      }
      p.needsUpdate = true;
    }
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
