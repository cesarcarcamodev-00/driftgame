import * as THREE from 'three';
import { TRACK, WHEEL_R, type Car } from './car';

type Section = [z: number, low: number, high: number, halfLow: number, halfHigh: number];

/** Skin a row of four-cornered cross-sections into one flat-shaded shell. */
function loft(sections: Section[], material: THREE.Material) {
  const ring = ([z, low, high, a, b]: Section) => [[a, low, z], [b, high, z], [-b, high, z], [-a, low, z]];
  const pos: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const rings = sections.map(ring);
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      quad(rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]);
    }
  }
  const [first, last] = [rings[0], rings[rings.length - 1]];
  quad(first[3], first[2], first[1], first[0]);
  quad(last[0], last[1], last[2], last[3]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

function box(w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}

function makeWheel(tire: THREE.Material, rim: THREE.Material) {
  const g = new THREE.Group();
  const t = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.25, 20), tire);
  t.rotation.z = Math.PI / 2;
  g.add(t);
  for (let i = 0; i < 5; i++) {
    const spoke = box(0.262, 0.07, 0.21, rim, 0, 0, 0);
    const a = (i / 5) * Math.PI * 2;
    spoke.position.set(0, Math.cos(a) * 0.12, Math.sin(a) * 0.12);
    spoke.rotation.x = a + Math.PI / 2;
    g.add(spoke);
  }
  return g;
}

/** Soft dark patch under the car, much cheaper on phones than a real shadow. */
function makeShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 6, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,.75)');
  grad.addColorStop(0.55, 'rgba(0,0,0,.5)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 5.6),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.05;
  m.renderOrder = 2;
  return m;
}

/** Low-poly coupe. Faces +Z with its origin at the centre of gravity, on the ground. */
export class CarModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private wheels: THREE.Group[] = [];
  private spin = [0, 0, 0, 0];
  private brakeLight = new THREE.MeshBasicMaterial({ color: 0x7a1410 });

  constructor() {
    const std = (color: number, roughness: number, metalness = 0) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
    const paint = std(0xf2efe9, 0.35, 0.1);
    const red = std(0xd8261c, 0.45);
    const dark = std(0x17161a, 0.7);
    const glass = std(0x14202b, 0.12, 0.4);
    const rim = std(0xc9a45c, 0.35, 0.5);
    const lamp = new THREE.MeshBasicMaterial({ color: 0xfff1cf });

    const lower = loft([
      [-2.08, 0.34, 0.82, 0.74, 0.7],
      [-1.95, 0.24, 0.94, 0.84, 0.78],
      [-1.2, 0.2, 0.95, 0.88, 0.82],
      [0.75, 0.2, 0.86, 0.87, 0.8],
      [1.75, 0.22, 0.72, 0.85, 0.74],
      [2.12, 0.28, 0.58, 0.72, 0.66],
    ], paint);
    const cabin = loft([
      [-1.55, 0.92, 0.95, 0.74, 0.66],
      [-0.8, 0.9, 1.27, 0.76, 0.56],
      [0.05, 0.86, 1.29, 0.76, 0.56],
      [0.85, 0.82, 0.86, 0.74, 0.64],
    ], glass);
    const roof = loft([
      [-0.84, 1.255, 1.3, 0.575, 0.54],
      [0.08, 1.27, 1.32, 0.575, 0.54],
    ], paint);

    this.body.add(lower, cabin, roof);
    for (const side of [1, -1]) {
      this.body.add(
        box(0.03, 0.12, 2.4, red, side * 0.885, 0.42, -0.1), // side stripe
        box(0.1, 0.1, 2.0, dark, side * 0.86, 0.2, 0), // skirt
        box(0.34, 0.1, 0.08, lamp, side * 0.48, 0.52, 2.09),
        box(0.4, 0.12, 0.06, this.brakeLight, side * 0.45, 0.7, -2.08),
        box(0.05, 0.24, 0.12, dark, side * 0.5, 1.04, -1.85), // wing stand
        box(0.14, 0.09, 0.16, paint, side * 0.86, 0.95, 0.52), // mirror
      );
    }
    this.body.add(
      box(1.5, 0.04, 0.34, red, 0, 1.17, -1.88), // wing
      box(1.56, 0.05, 0.4, dark, 0, 0.22, 2.02), // splitter
      box(1.3, 0.16, 0.12, dark, 0, 0.36, -2.06), // rear bumper
    );

    const tire = std(0x101012, 0.95);
    for (let i = 0; i < 4; i++) {
      const w = makeWheel(tire, rim);
      w.rotation.order = 'YXZ';
      this.wheels.push(w);
      this.root.add(w);
    }
    this.root.add(this.body, makeShadow());
  }

  update(car: Car, dt: number, braking: boolean) {
    // Real suspension moves a few degrees; this follows the same loads the tires feel.
    this.body.rotation.x = -car.pitchAcc * 0.0045;
    this.body.rotation.z = car.rollAcc * 0.007;
    this.body.position.z = (car.wheels[0].x + car.wheels[2].x) / 2;
    this.brakeLight.color.setHex(braking ? 0xff3a22 : 0x7a1410);
    car.wheels.forEach((w, i) => {
      this.spin[i] = (this.spin[i] + w.w * dt) % (Math.PI * 2);
      const mesh = this.wheels[i];
      mesh.position.set((w.y > 0 ? 1 : -1) * (TRACK / 2 + 0.02), WHEEL_R, w.x);
      mesh.rotation.set(this.spin[i], i < 2 ? car.steer : 0, 0);
    });
  }
}
