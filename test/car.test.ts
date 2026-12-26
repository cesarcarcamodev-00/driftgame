import { describe, expect, it } from 'vitest';
import { Car, type Controls, G, MASS, STEP } from '../src/car';
import { steerAngle } from '../src/driver';
import { ASSIST_PRESETS, DEFAULTS, type Tuning } from '../src/params';

type Input = Partial<Omit<Controls, 'steer'>> & { steer?: number };
const deg = (r: number) => (r * 180) / Math.PI;

function drive(car: Car, seconds: number, input: (t: number) => Input, each?: (t: number) => void) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) {
    const c = { throttle: 0, brake: 0, handbrake: false, clutch: false, steer: 0, ...input(i * STEP) };
    car.step({ ...c, steer: steerAngle(car, c.steer) });
    each?.(i * STEP);
  }
}

/** Accelerate, then flick left with the handbrake. */
function enterDrift(tuning: Partial<Tuning> = {}) {
  const car = new Car({ ...DEFAULTS, ...tuning });
  drive(car, 4.7, (t) => (t < 4 ? { throttle: 0.9 } : { steer: 1, handbrake: t > 4.2 }));
  return car;
}

describe('car', () => {
  it('stays put when parked', () => {
    const car = new Car({ ...DEFAULTS });
    drive(car, 5, () => ({}));
    expect(Math.hypot(car.x, car.z)).toBeLessThan(0.05);
  });

  it('accelerates in a straight line without exceeding tire grip', () => {
    const car = new Car({ ...DEFAULTS });
    let last = 0;
    let peak = 0;
    drive(car, 5, () => ({ throttle: 1 }), () => {
      peak = Math.max(peak, (car.speed - last) / STEP);
      last = car.speed;
    });
    expect(car.speed * 3.6).toBeGreaterThan(70);
    expect(Math.abs(car.x)).toBeLessThan(0.01);
    expect(peak).toBeLessThan(DEFAULTS.gripRear * 1.12 * G);
  });

  it('brakes to a stop, then reverses', () => {
    const car = new Car({ ...DEFAULTS });
    drive(car, 4, () => ({ throttle: 1 }));
    drive(car, 6, () => ({ brake: 1 }));
    expect(car.gear).toBe(-1);
    expect(car.forwardSpeed).toBeLessThan(-2);
    drive(car, 4, () => ({ throttle: 1 }));
    expect(car.forwardSpeed).toBeGreaterThan(2);
  });

  it('moves load forward under braking and outward in a corner', () => {
    const car = new Car({ ...DEFAULTS });
    const load = () => car.wheels.map((w) => w.load);
    drive(car, 4, () => ({ throttle: 0.8 }));
    drive(car, 0.5, () => ({ brake: 1 }));
    const [fl, fr] = load();
    expect(fl + fr).toBeGreaterThan(MASS * G * DEFAULTS.frontWeight * 1.1);

    const turn = new Car({ ...DEFAULTS });
    drive(turn, 3, () => ({ throttle: 0.6 }));
    drive(turn, 0.6, () => ({ steer: 0.5, throttle: 0.2 }));
    expect(turn.wheels[1].load).toBeGreaterThan(turn.wheels[0].load);
  });

  it('holds a drift, and more steering gives more angle', () => {
    const angles = [0.3, 0.6, 1].map((steer) => {
      const car = enterDrift();
      let lo = 180;
      let hi = -180;
      drive(car, 6, () => ({ throttle: 0.8, steer }), (t) => {
        if (t < 2) return;
        lo = Math.min(lo, deg(car.driftAngle));
        hi = Math.max(hi, deg(car.driftAngle));
      });
      expect(hi - lo).toBeLessThan(8);
      expect(car.speed * 3.6).toBeGreaterThan(40);
      return lo;
    });
    expect(angles[0]).toBeGreaterThan(25);
    expect(angles[1]).toBeGreaterThan(angles[0]);
    expect(angles[2]).toBeGreaterThan(angles[1]);
    expect(angles[2]).toBeLessThan(60);
  });

  it('straightens when the thumb lets go, and can switch sides', () => {
    const straight = enterDrift();
    drive(straight, 4.5, () => ({ throttle: 0.8 }));
    expect(Math.abs(deg(straight.driftAngle))).toBeLessThan(6);

    const flip = enterDrift();
    drive(flip, 1, () => ({ throttle: 0.8, steer: 0.5 }));
    drive(flip, 4, () => ({ throttle: 0.8, steer: -0.6 }));
    expect(deg(flip.driftAngle)).toBeLessThan(-20);
  });

  it('spins without a countersteering driver when help is off', () => {
    const car = enterDrift(ASSIST_PRESETS.Sim);
    let most = 0;
    drive(car, 3, () => ({ throttle: 0.8 }), () => (most = Math.max(most, Math.abs(deg(car.driftAngle)))));
    expect(most).toBeGreaterThan(100);
  });

  it('breaks the rear loose with a clutch kick', () => {
    const cruise = (kick: boolean) => {
      const car = new Car({ ...DEFAULTS });
      drive(car, 4, () => ({ throttle: 0.6 }));
      drive(car, 1, () => ({ throttle: 0.1 }));
      let slip = 0;
      drive(car, 0.8, (t) => ({ throttle: 0.5, clutch: kick && t < 0.35 }), () => (slip = Math.max(slip, car.wheels[2].slip)));
      return slip;
    };
    expect(cruise(true)).toBeGreaterThan(1.5);
    expect(cruise(true)).toBeGreaterThan(cruise(false) * 1.5);
  });

  it('handles left and right the same', () => {
    const run = (side: number) => {
      const car = new Car({ ...DEFAULTS });
      drive(car, 6, (t) => ({ throttle: 0.9, steer: t > 3 ? 0.6 * side : 0 }));
      return car;
    };
    expect(run(1).x).toBeCloseTo(-run(-1).x, 3);
  });

  it('survives random inputs at extreme tunings and stays inside the walls', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const extremes: Partial<Tuning>[] = [
      {},
      { power: 700, gripFront: 1.6, gripRear: 1.6, transfer: 1.6, slideGrip: 0.6, diffLock: 1, frontWeight: 0.42, steerLock: 65, steerSpeed: 900 },
      { power: 700, gripFront: 0.6, gripRear: 0.6, transfer: 0, slideGrip: 0.98, diffLock: 0, frontWeight: 0.62, assist: 0 },
    ];
    for (const tuning of extremes) {
      const car = new Car({ ...DEFAULTS, ...tuning });
      let c: Input = {};
      for (let n = 0; n < 200; n++) {
        c = { steer: rand() * 2 - 1, throttle: rand() > 0.3 ? rand() : 0, brake: rand() > 0.8 ? 1 : 0, handbrake: rand() > 0.85, clutch: rand() > 0.9 };
        drive(car, 0.5, () => c, () => {
          car.collideWalls(60, 40);
          if (!(car.speed < 90 && Math.abs(car.yawRate) < 15)) throw new Error(`unstable: ${car.speed} m/s, yaw ${car.yawRate}`);
        });
        expect(Math.abs(car.x)).toBeLessThan(61);
        expect(Math.abs(car.z)).toBeLessThan(41);
      }
    }
  });
});
