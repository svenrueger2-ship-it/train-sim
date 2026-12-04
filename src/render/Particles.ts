/**
 * Partikelsystem für Rauch, Dampf und Abgase (ein Draw-Call, eigener Shader mit Größe/Alpha je Partikel).
 */
import * as THREE from 'three';
import { smokeTexture } from './textures';

const MAX = 6000;

export class Particles {
  points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private maxLife = new Float32Array(MAX);
  private size0 = new Float32Array(MAX);
  private grow = new Float32Array(MAX);
  private col = new Float32Array(MAX * 3);
  private alpha = new Float32Array(MAX);
  private alpha0 = new Float32Array(MAX);
  private sizeA = new Float32Array(MAX);
  private next = 0;
  wind = new THREE.Vector3(1.2, 0, 0.5);

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('size', new THREE.BufferAttribute(this.sizeA, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: smokeTexture() }, scale: { value: 600 }, light: { value: 1 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } },
      vertexShader: `attribute float alpha; attribute float size; attribute vec3 color; varying float vA; varying vec3 vC; varying float vFog; uniform float scale; uniform float fogDensity;
        void main(){ vA=alpha; vC=color; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*scale/(-mv.z); gl_Position=projectionMatrix*mv; float d=length(mv.xyz); vFog=1.0-exp(-fogDensity*fogDensity*d*d); }`,
      fragmentShader: `uniform sampler2D map; uniform float light; uniform vec3 fogColor; varying float vA; varying vec3 vC; varying float vFog;
        void main(){ vec4 t=texture2D(map, gl_PointCoord); if(t.a*vA<0.01) discard; vec3 c=mix(vC*light, fogColor, vFog); gl_FragColor=vec4(c, t.a*vA); }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, opts: { life: number; size: number; grow: number; color: THREE.Color; alpha: number }) {
    const i = this.next; this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    this.life[i] = 0; this.maxLife[i] = opts.life; this.size0[i] = opts.size; this.grow[i] = opts.grow;
    this.col[i * 3] = opts.color.r; this.col[i * 3 + 1] = opts.color.g; this.col[i * 3 + 2] = opts.color.b;
    this.alpha0[i] = opts.alpha;
  }

  update(dt: number, light: number, scene: THREE.Scene, viewportH: number) {
    const u = (this.points.material as THREE.ShaderMaterial).uniforms;
    u.light.value = light; u.scale.value = viewportH * 0.9;
    const fog = scene.fog as THREE.FogExp2 | null;
    if (fog) { u.fogColor.value.copy(fog.color); u.fogDensity.value = fog.density; }
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] >= this.maxLife[i]) { this.alpha[i] = 0; continue; }
      this.life[i] += dt;
      const f = this.life[i] / this.maxLife[i];
      this.vel[i * 3] += (this.wind.x - this.vel[i * 3]) * dt * 0.4;
      this.vel[i * 3 + 2] += (this.wind.z - this.vel[i * 3 + 2]) * dt * 0.4;
      this.vel[i * 3 + 1] *= 1 - dt * 0.25;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.sizeA[i] = this.size0[i] + this.grow[i] * this.life[i];
      this.alpha[i] = this.alpha0[i] * Math.min(1, f * 8) * (1 - f) * (1 - f);
    }
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.size as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}
