import * as THREE from 'three';
import type { Car } from './car';

export const PAD_X = 150;
export const PAD_Z = 110;

const HORIZON = 0xd98a6a;

function sky() {
  const g = new THREE.SphereGeometry(700, 24, 16);
  const top = new THREE.Color(0x2c2440);
  const mid = new THREE.Color(0x8c4a5c);
  const low = new THREE.Color(HORIZON);
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const h = Math.max(0, p.getY(i) / 700);
    if (h < 0.25) c.lerpColors(low, mid, h / 0.25);
    else c.lerpColors(mid, top, Math.min(1, (h - 0.25) / 0.45));
    c.toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }));
}

/** Tileable asphalt: speckle for a sense of speed, and slab joints every 10 m. */
function asphalt(anisotropy: number) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#56525a';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 12000; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,240,230,.09)' : 'rgba(0,0,0,.16)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6);
  }
  ctx.fillStyle = 'rgba(20,18,24,.55)';
  ctx.fillRect(0, 0, size, 4);
  ctx.fillRect(0, 0, 4, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set((PAD_X * 2) / 10, (PAD_Z * 2) / 10);
  t.anisotropy = anisotropy;
  return t;
}

interface Cone {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  tilt: number; spin: number; dir: number;
  state: 'up' | 'moving' | 'down';
}

export class World {
  readonly scene = new THREE.Scene();
  private cones: Cone[] = [];
  private coneMesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();

  constructor(anisotropy: number) {
    const { scene } = this;
    scene.fog = new THREE.Fog(HORIZON, 120, 620);
    scene.add(sky());
    scene.add(new THREE.HemisphereLight(0xffd9c4, 0x4a3d4c, 2.2));
    const sun = new THREE.DirectionalLight(0xffc9a0, 2.6);
    sun.position.set(-60, 45, -40);
    scene.add(sun);

    const flat = (g: THREE.BufferGeometry, m: THREE.Material, y: number) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = y;
      scene.add(mesh);
      return mesh;
    };
    flat(new THREE.PlaneGeometry(1500, 1500), new THREE.MeshLambertMaterial({ color: 0x4b3b3e }), -0.15);
    flat(new THREE.PlaneGeometry(PAD_X * 2, PAD_Z * 2), new THREE.MeshLambertMaterial({ map: asphalt(anisotropy) }), 0);

    // Painted guides: a figure of eight made of two rings, and a start box.
    const white = new THREE.MeshBasicMaterial({ color: 0xe9e2d8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const yellow = new THREE.MeshBasicMaterial({ color: 0xe5b03a, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const x of [-48, 48]) {
      flat(new THREE.RingGeometry(13.8, 14.1, 72), yellow, 0.01).position.x = x;
      flat(new THREE.RingGeometry(47.6, 48, 128), white, 0.01).position.x = x;
    }
    for (const x of [-2.2, 2.2]) flat(new THREE.PlaneGeometry(0.2, 7), white, 0.01).position.set(x, 0.01, -80);
    flat(new THREE.PlaneGeometry(4.6, 0.3), white, 0.01).position.set(0, 0.01, -76.5);

    this.barriers();
    this.surroundings();

    for (const x of [-48, 48]) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        this.addCone(x + Math.cos(a) * 13, Math.sin(a) * 13);
      }
    }
    for (let i = 0; i < 9; i++) this.addCone(-64 + i * 16, 86);
    const coneGeo = new THREE.ConeGeometry(0.2, 0.62, 10);
    this.coneMesh = new THREE.InstancedMesh(coneGeo, new THREE.MeshLambertMaterial({ color: 0xff5a1f, emissive: 0x4a1200 }), this.cones.length);
    this.coneMesh.frustumCulled = false;
    scene.add(this.coneMesh);
    this.resetCones();
  }

  private addCone(x: number, z: number) {
    this.cones.push({ x, y: 0, z, vx: 0, vy: 0, vz: 0, tilt: 0, spin: 0, dir: 0, state: 'up' });
    this.coneHome.push([x, z]);
  }
  private coneHome: [number, number][] = [];

  resetCones() {
    this.cones.forEach((c, i) => {
      const [x, z] = this.coneHome[i];
      Object.assign(c, { x, z, y: 0, vx: 0, vy: 0, vz: 0, tilt: 0, spin: 0, dir: 0, state: 'up' });
      this.placeCone(i);
    });
  }

  private placeCone(i: number) {
    const c = this.cones[i];
    // Lean over towards the direction it was knocked in, resting on its side.
    this.dummy.position.set(c.x, c.y + 0.31 * Math.cos(c.tilt) + 0.16 * Math.sin(c.tilt), c.z);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.rotateY(c.dir);
    this.dummy.rotateX(c.tilt);
    this.dummy.updateMatrix();
    this.coneMesh.setMatrixAt(i, this.dummy.matrix);
    this.coneMesh.instanceMatrix.needsUpdate = true;
  }

  updateCones(car: Car, dt: number) {
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    this.cones.forEach((c, i) => {
      const dx = c.x - car.x;
      const dz = c.z - car.z;
      if (c.y < 0.8 && dx * dx + dz * dz < 9) {
        const along = dx * sin + dz * cos;
        const left = dx * cos - dz * sin;
        if (Math.abs(along) < 2.3 && Math.abs(left) < 1.05) {
          // Take the speed of the part of the car that hit it, plus a nudge outward.
          const px = car.vx + car.yawRate * dz;
          const pz = car.vz - car.yawRate * dx;
          const hit = Math.hypot(px, pz);
          const out = Math.sign(left) || 1;
          c.vx = px * 1.1 + cos * out * 1.5;
          c.vz = pz * 1.1 - sin * out * 1.5;
          c.vy = Math.min(5, 0.8 + hit * 0.18);
          c.dir = Math.atan2(c.vx, c.vz);
          c.spin = 4 + hit * 0.4;
          c.state = 'moving';
        }
      }
      if (c.state !== 'moving') return;
      c.vy -= 9.81 * dt;
      c.y += c.vy * dt;
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      c.tilt += c.spin * dt;
      if (Math.abs(c.x) > PAD_X - 1) { c.x = Math.sign(c.x) * (PAD_X - 1); c.vx *= -0.3; }
      if (Math.abs(c.z) > PAD_Z - 1) { c.z = Math.sign(c.z) * (PAD_Z - 1); c.vz *= -0.3; }
      if (c.y <= 0) {
        c.y = 0;
        c.vy = c.vy < -1.5 ? -c.vy * 0.35 : 0;
        const drag = Math.exp(-4 * dt);
        c.vx *= drag;
        c.vz *= drag;
        c.spin *= drag;
        if (c.vy === 0) {
          c.tilt = Math.PI / 2;
          if (Math.hypot(c.vx, c.vz) < 0.2) c.state = 'down';
        }
      }
      this.placeCone(i);
    });
  }

  private barriers() {
    const len = 4;
    const spots: [number, number, boolean][] = [];
    for (let x = -PAD_X + len / 2; x < PAD_X; x += len) spots.push([x, PAD_Z + 0.4, true], [x, -PAD_Z - 0.4, true]);
    for (let z = -PAD_Z + len / 2; z < PAD_Z; z += len) spots.push([PAD_X + 0.4, z, false], [-PAD_X - 0.4, z, false]);
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(len - 0.08, 1, 0.8), new THREE.MeshLambertMaterial(), spots.length);
    const colors = [new THREE.Color(0xd8261c), new THREE.Color(0xefe8dc)];
    spots.forEach(([x, z, alongX], i) => {
      this.dummy.position.set(x, 0.5, z);
      this.dummy.rotation.set(0, alongX ? 0 : Math.PI / 2, 0);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
      mesh.setColorAt(i, colors[(i >> 1) % 2]);
    });
    this.scene.add(mesh);
  }

  private surroundings() {
    // Floodlight masts, which also give the eye something to judge rotation by.
    const pole = new THREE.MeshLambertMaterial({ color: 0x3a3038 });
    const lamp = new THREE.MeshBasicMaterial({ color: 0xffe9c2, fog: false });
    for (const x of [-PAD_X - 8, -50, 50, PAD_X + 8]) {
      for (const z of [-PAD_Z - 8, PAD_Z + 8]) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 22, 6), pole);
        mast.position.set(x, 11, z);
        const head = new THREE.Mesh(new THREE.BoxGeometry(5, 1.6, 0.5), lamp);
        head.position.set(x, 22, z - Math.sign(z) * 0.5);
        this.scene.add(mast, head);
      }
    }
    // Two rings of hills, the far one paler.
    for (const [radius, height, color, seed] of [[560, 95, 0xa8646a, 1], [430, 52, 0x6d4351, 5]] as const) {
      const n = 96;
      const pos: number[] = [];
      const ridge = (i: number) => {
        const a = ((i % n) / n) * Math.PI * 2;
        return height * (0.5 + 0.22 * Math.sin(a * 5 + seed) + 0.16 * Math.sin(a * 11 + seed * 2) + 0.12 * Math.sin(a * 23 + seed * 3));
      };
      for (let i = 0; i < n; i++) {
        const [a, b] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
        const p = [Math.cos(a) * radius, Math.sin(a) * radius, Math.cos(b) * radius, Math.sin(b) * radius];
        pos.push(p[0], -2, p[1], p[0], ridge(i), p[1], p[2], ridge(i + 1), p[3]);
        pos.push(p[0], -2, p[1], p[2], ridge(i + 1), p[3], p[2], -2, p[3]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      this.scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false })));
    }
  }
}
