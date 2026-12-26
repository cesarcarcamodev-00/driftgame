import type { Tuning } from './params';

/**
 * Drift car model. Body frame: x forward, y left, positive yaw turns left.
 * World frame matches three.js on the ground plane: heading 0 faces +Z, left is +X.
 *
 * The body moves in the ground plane (two translations and yaw). Each wheel has
 * its own spin, load and tire force. Pitch and roll are damped springs that decide
 * how load moves between the wheels, so braking and flicks take time to settle.
 */

export interface Controls {
  /** Front wheel angle in radians, positive left. */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
  clutch: boolean;
}

export interface Wheel {
  x: number;
  y: number;
  /** Spin, rad/s. */
  w: number;
  load: number;
  /** Combined slip, where 1 is peak grip and above 1 is sliding. */
  slip: number;
}

export const G = 9.81;
export const MASS = 1250;
export const WHEELBASE = 2.55;
export const TRACK = 1.5;
export const WHEEL_R = 0.32;
export const HALF_LENGTH = 2.15;
export const HALF_WIDTH = 0.88;
export const REDLINE = 7400;

export const STEP = 1 / 120;
/** Wheel spin and tire forces are stiff, so each step is split further. */
const SUBSTEPS = 8;

const YAW_INERTIA = 1900;
const CG_HEIGHT = 0.5;
const WHEEL_INERTIA = 1.2;
const ENGINE_INERTIA = 0.16;
const GEARS = [3.32, 2.05, 1.5, 1.16, 0.92];
const REVERSE = -3.3;
const FINAL = 3.9;
const IDLE = 900;
const CLUTCH_TORQUE = 900;
const PEAK_SLIP = 0.14;
/** Slip is measured against at least this speed, which keeps parking speeds stable. */
const MIN_SLIP_SPEED = 5;
const DRAG = 0.42;
const ROLLING = 0.014;
const BRAKE_FRONT = 1150;
const BRAKE_REAR = 560;
const HANDBRAKE = 2600;
const ROLL_FRONT_SHARE = 0.55;
const SUSPENSION_FREQ = 11;
const SUSPENSION_DAMP = 0.6;
const SHIFT_TIME = 0.16;
const RPM = 60 / (2 * Math.PI);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Engine torque relative to its peak. Flat in the middle, soft at both ends. */
function torqueShape(rpm: number): number {
  const x = rpm / REDLINE;
  return clamp(0.45 + 2.0 * x - 1.72 * x * x, 0.3, 1.04);
}
/** Highest value of rpm (rad/s) times torqueShape, used to turn horsepower into torque. */
const POWER_PEAK = (() => {
  let best = 0;
  for (let r = 1000; r <= REDLINE; r += 50) best = Math.max(best, (r / RPM) * torqueShape(r));
  return best;
})();

export class Car {
  x = 0;
  z = 0;
  heading = 0;
  vx = 0; // world velocity
  vz = 0;
  yawRate = 0;
  engine = IDLE / RPM;
  /** -1 reverse, otherwise index into GEARS. */
  gear = 0;
  steer = 0;
  /** Filtered body accelerations in m/s², which drive weight transfer and lean. */
  pitchAcc = 0;
  rollAcc = 0;
  wheels: Wheel[] = [];

  private pitchVel = 0;
  private rollVel = 0;
  private shiftTimer = 0;
  private shiftHold = 0;

  constructor(public tuning: Tuning) {
    this.reset();
  }

  reset(x = 0, z = 0, heading = 0) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = this.vz = this.yawRate = 0;
    this.engine = IDLE / RPM;
    this.gear = 0;
    this.steer = 0;
    this.pitchAcc = this.rollAcc = this.pitchVel = this.rollVel = 0;
    this.shiftTimer = this.shiftHold = 0;
    this.wheels = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, w: 0, load: 0, slip: 0 }));
    this.updateLoads();
  }

  get forwardSpeed() {
    return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);
  }
  get leftSpeed() {
    return this.vx * Math.cos(this.heading) - this.vz * Math.sin(this.heading);
  }
  get speed() {
    return Math.hypot(this.vx, this.vz);
  }
  get rpm() {
    return this.engine * RPM;
  }
  /** Angle between where the car points and where it goes. Positive: nose left of travel. */
  get driftAngle() {
    return this.speed < 2 ? 0 : -Math.atan2(this.leftSpeed, this.forwardSpeed);
  }

  /** Advance by STEP seconds. */
  step(c: Controls) {
    this.steer = c.steer;
    // Holding the brake at a standstill selects reverse, where the pedals swap roles.
    const v = this.forwardSpeed;
    if (this.gear >= 0 && c.brake > 0.1 && c.throttle < 0.05 && this.speed < 0.8) this.gear = -1;
    else if (this.gear < 0 && c.throttle > 0.05 && v > -0.8) this.gear = 0;
    const reversing = this.gear < 0;
    const gas = reversing ? c.brake : c.throttle;
    const brake = reversing ? c.throttle : c.brake;

    this.autoShift(gas, c);
    const dt = STEP / SUBSTEPS;
    let ax = 0;
    let ay = 0;
    for (let i = 0; i < SUBSTEPS; i++) {
      const a = this.substep(dt, gas, brake, c);
      ax += a[0] / SUBSTEPS;
      ay += a[1] / SUBSTEPS;
    }
    this.updateSuspension(ax, ay);
  }

  private get ratio() {
    return (this.gear < 0 ? REVERSE : GEARS[this.gear]) * FINAL;
  }

  private autoShift(gas: number, c: Controls) {
    this.shiftTimer = Math.max(0, this.shiftTimer - STEP);
    this.shiftHold = Math.max(0, this.shiftHold - STEP);
    if (this.gear < 0 || this.shiftHold > 0 || c.clutch || c.handbrake) return;
    const wheel = (this.wheels[2].w + this.wheels[3].w) / 2;
    const rpmIn = (gear: number, w: number) => w * GEARS[gear] * FINAL * RPM;
    const road = Math.max(0, this.forwardSpeed) / WHEEL_R;
    const up = this.gear + 1;
    // While the tires spin, hold the gear until the car itself is fast enough for the next one.
    if (up < GEARS.length && rpmIn(this.gear, wheel) > REDLINE * 0.94 && rpmIn(up, road) > 2600) {
      this.shiftTo(up);
    } else if (this.gear > 0) {
      const down = this.gear - 1;
      // First gear is too short to drift in, so only use it when nearly stopped.
      const limit = gas > 0.5 ? 3500 : 2300;
      if (rpmIn(this.gear, wheel) < limit && rpmIn(down, wheel) < REDLINE * 0.75 && (down > 0 || road < 4)) {
        this.shiftTo(down);
      }
    }
  }

  private shiftTo(gear: number) {
    this.gear = gear;
    this.shiftTimer = SHIFT_TIME;
    this.shiftHold = 0.7;
  }

  private substep(dt: number, gas: number, brake: number, c: Controls): [number, number] {
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    const v = this.vx * sin + this.vz * cos;
    const u = this.vx * cos - this.vz * sin;

    this.driveline(dt, gas, c);
    this.brakes(dt, brake, c.handbrake);

    let fx = 0;
    let fy = 0;
    let torque = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const front = i < 2;
      const delta = front ? c.steer : 0;
      const cd = Math.cos(delta);
      const sd = Math.sin(delta);
      const px = v - this.yawRate * w.y;
      const py = u + this.yawRate * w.x;
      const along = px * cd + py * sd;
      const across = -px * sd + py * cd;

      const [f, l] = this.tire(w, along, across, front);
      w.w -= (f * WHEEL_R * dt) / WHEEL_INERTIA;

      const bx = f * cd - l * sd;
      const by = f * sd + l * cd;
      fx += bx;
      fy += by;
      torque += w.x * by - w.y * bx;
    }

    const speed = Math.hypot(v, u);
    const resist = DRAG * speed + ROLLING * MASS * G / Math.max(speed, 1);
    const ax = (fx - resist * v) / MASS;
    const ay = (fy - resist * u) / MASS;

    this.vx += (ax * sin + ay * cos) * dt;
    this.vz += (ax * cos - ay * sin) * dt;
    this.yawRate += (torque / YAW_INERTIA) * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.heading += this.yawRate * dt;
    return [ax, ay];
  }

  /**
   * Tire force from combined slip. Grip rises to a peak, then falls towards
   * `slideGrip`. Forward and sideways slip share one budget, so wheelspin
   * uses up the grip that was holding the car sideways.
   */
  private tire(w: Wheel, along: number, across: number, front: boolean): [number, number] {
    const roll = w.w * WHEEL_R;
    const ref = Math.max(Math.abs(along), Math.abs(roll), MIN_SLIP_SPEED);
    const sx = (roll - along) / ref / PEAK_SLIP;
    const sy = -across / ref / PEAK_SLIP;
    const s = Math.hypot(sx, sy);
    w.slip = s;
    if (s < 1e-6 || w.load <= 0) return [0, 0];

    const t = this.tuning;
    const shape = 2 - (2 / Math.PI) * Math.asin(t.slideGrip);
    const stiffness = Math.tan(Math.PI / (2 * shape));
    const curve = Math.sin(shape * Math.atan(stiffness * s));
    // A heavily loaded tire grips a little less per kilo, so weight transfer costs grip.
    const nominal = (MASS * G) / 4;
    const mu = (front ? t.gripFront : t.gripRear) * clamp(1.0 - 0.12 * (w.load / nominal - 1), 0.7, 1.12);
    const force = (mu * w.load * curve) / s;
    return [force * sx, force * sy];
  }

  private driveline(dt: number, gas: number, c: Controls) {
    const [, , rl, rr] = this.wheels;
    const rpm = this.rpm;
    const peakTorque = (this.tuning.power * 745.7) / POWER_PEAK;
    const throttle = rpm > REDLINE || this.shiftTimer > 0 ? 0 : gas;
    const friction = 18 + rpm * 0.006;
    let torque = throttle * (peakTorque * torqueShape(rpm) + friction) - friction;
    if (rpm < IDLE) torque += (IDLE - rpm) * 0.6;
    this.engine = Math.max(0, this.engine + (torque / ENGINE_INERTIA) * dt);

    // Clutch: a friction coupling that pulls engine and wheels to the same speed.
    const open = c.clutch || c.handbrake || this.shiftTimer > 0;
    const bite = open ? 0 : clamp((this.rpm - IDLE) / 900, 0, 1);
    if (bite > 0) {
      const ratio = this.ratio;
      const slip = this.engine - ((rl.w + rr.w) / 2) * ratio;
      const max = Math.max(CLUTCH_TORQUE, peakTorque * 1.6) * bite * dt;
      const impulse = clamp(slip / (1 / ENGINE_INERTIA + (ratio * ratio) / (2 * WHEEL_INERTIA)), -max, max);
      this.engine -= impulse / ENGINE_INERTIA;
      const dw = (impulse * ratio) / (2 * WHEEL_INERTIA);
      rl.w += dw;
      rr.w += dw;
    }

    // Limited-slip differential: friction that resists a speed difference side to side.
    const lock = this.tuning.diffLock * 2500 * dt;
    const move = clamp(((rl.w - rr.w) / 2) * WHEEL_INERTIA, -lock, lock) / WHEEL_INERTIA;
    rl.w -= move;
    rr.w += move;
  }

  private brakes(dt: number, brake: number, handbrake: boolean) {
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const t = brake * (i < 2 ? BRAKE_FRONT : BRAKE_REAR) + (handbrake && i > 1 ? HANDBRAKE : 0);
      const dw = (t * dt) / WHEEL_INERTIA;
      w.w = Math.abs(w.w) <= dw ? 0 : w.w - Math.sign(w.w) * dw;
    }
  }

  private updateSuspension(ax: number, ay: number) {
    const k = SUSPENSION_FREQ * SUSPENSION_FREQ;
    const d = 2 * SUSPENSION_DAMP * SUSPENSION_FREQ;
    this.pitchVel += (k * (ax - this.pitchAcc) - d * this.pitchVel) * STEP;
    this.pitchAcc += this.pitchVel * STEP;
    this.rollVel += (k * (ay - this.rollAcc) - d * this.rollVel) * STEP;
    this.rollAcc += this.rollVel * STEP;
    this.updateLoads();
  }

  private updateLoads() {
    const t = this.tuning;
    const a = WHEELBASE * (1 - t.frontWeight);
    const b = WHEELBASE - a;
    const long = (t.transfer * MASS * this.pitchAcc * CG_HEIGHT) / WHEELBASE;
    const lat = (t.transfer * MASS * this.rollAcc * CG_HEIGHT) / TRACK;
    const total = MASS * G;
    const front = clamp(total * t.frontWeight - long, 0, total);
    const rear = total - front;
    this.wheels.forEach((w, i) => {
      const isFront = i < 2;
      const left = i % 2 === 0;
      w.x = isFront ? a : -b;
      w.y = left ? TRACK / 2 : -TRACK / 2;
      const axle = isFront ? front : rear;
      // Accelerating left leans the car right and loads the right-hand wheels.
      const shift = lat * (isFront ? ROLL_FRONT_SHARE : 1 - ROLL_FRONT_SHARE);
      w.load = clamp(axle / 2 + (left ? -shift : shift), 0, axle);
    });
  }

  /** Keep the car inside a rectangular wall. Returns the hardest hit in m/s. */
  collideWalls(halfX: number, halfZ: number): number {
    let hardest = 0;
    for (const [cx, cy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const sin = Math.sin(this.heading);
      const cos = Math.cos(this.heading);
      const lx = cx * HALF_LENGTH;
      const ly = cy * HALF_WIDTH;
      const rx = lx * sin + ly * cos;
      const rz = lx * cos - ly * sin;
      const px = this.x + rx;
      const pz = this.z + rz;
      if (Math.abs(px) > halfX) {
        this.x -= px - Math.sign(px) * halfX;
        hardest = Math.max(hardest, this.wallImpulse(rx, rz, -Math.sign(px), 0));
      }
      if (Math.abs(pz) > halfZ) {
        this.z -= pz - Math.sign(pz) * halfZ;
        hardest = Math.max(hardest, this.wallImpulse(rx, rz, 0, -Math.sign(pz)));
      }
    }
    return hardest;
  }

  private wallImpulse(rx: number, rz: number, nx: number, nz: number): number {
    // Yaw about +Y moves a point at (rx, rz) by (rz, -rx) per radian.
    const pvx = this.vx + this.yawRate * rz;
    const pvz = this.vz - this.yawRate * rx;
    const into = pvx * nx + pvz * nz;
    if (into >= 0) return 0;
    const armN = rz * nx - rx * nz;
    const jn = (-1.2 * into) / (1 / MASS + (armN * armN) / YAW_INERTIA);
    const tx = -nz;
    const tz = nx;
    const armT = rz * tx - rx * tz;
    const along = pvx * tx + pvz * tz;
    const jt = clamp(-along / (1 / MASS + (armT * armT) / YAW_INERTIA), -0.25 * jn, 0.25 * jn);
    this.vx += (jn * nx + jt * tx) / MASS;
    this.vz += (jn * nz + jt * tz) / MASS;
    this.yawRate += (jn * armN + jt * armT) / YAW_INERTIA;
    return -into;
  }
}
