import * as THREE from 'three';
import type { Car } from './car';

const MAX = 4000;
const HALF = 0.11;
const SPACING = 0.35;

interface Trail { x: number; z: number; lx: number; lz: number; rx: number; rz: number; a: number }

/** Rubber left by sliding tires: one shared strip of quads that overwrites its oldest. */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private pos = new THREE.BufferAttribute(new Float32Array(MAX * 12), 3);
  private col = new THREE.BufferAttribute(new Float32Array(MAX * 16), 4);
  private next = 0;
  private used = 0;
  private trails: (Trail | null)[] = [null, null, null, null];

  constructor() {
    const index = new Uint16Array(MAX * 6);
    for (let i = 0; i < MAX; i++) index.set([0, 1, 2, 2, 1, 3].map((k) => i * 4 + k), i * 6);
    const g = new THREE.BufferGeometry();
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.col.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.col);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  clear() {
    this.next = this.used = 0;
    this.trails.fill(null);
    this.mesh.geometry.setDrawRange(0, 0);
  }

  update(car: Car) {
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    car.wheels.forEach((w, i) => {
      const alpha = Math.min(0.8, Math.max(0, (w.slip - 1.1) * 0.45) * Math.min(1.4, w.load / 3000));
      if (alpha < 0.03) {
        this.trails[i] = null;
        return;
      }
      const x = car.x + w.x * sin + w.y * cos;
      const z = car.z + w.x * cos - w.y * sin;
      const last = this.trails[i];
      let dx = last ? x - last.x : car.vx;
      let dz = last ? z - last.z : car.vz;
      const d = Math.hypot(dx, dz);
      if (last ? d < SPACING : d < 0.5) return;
      dx /= d;
      dz /= d;
      const now = { x, z, lx: x + dz * HALF, lz: z - dx * HALF, rx: x - dz * HALF, rz: z + dx * HALF, a: alpha };
      if (last) this.quad(last, now);
      this.trails[i] = now;
    });
  }

  private quad(a: Trail, b: Trail) {
    const n = this.next;
    const y = 0.02;
    this.pos.array.set([a.lx, y, a.lz, a.rx, y, a.rz, b.lx, y, b.lz, b.rx, y, b.rz], n * 12);
    const c = [0.008, 0.007, 0.008];
    this.col.array.set([...c, a.a, ...c, a.a, ...c, b.a, ...c, b.a], n * 16);
    this.pos.addUpdateRange(n * 12, 12);
    this.col.addUpdateRange(n * 16, 16);
    this.pos.needsUpdate = this.col.needsUpdate = true;
    this.next = (n + 1) % MAX;
    this.used = Math.max(this.used, n + 1);
    this.mesh.geometry.setDrawRange(0, this.used * 6);
  }
}
