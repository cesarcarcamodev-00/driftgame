import { type Car, STEP } from './car';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Seconds of drift-angle growth the helper steers against. */
const ANGLE_DAMPING = 0.18;
/** Drift angle (radians) where the helper starts to resist going deeper. */
const DEEP_ANGLE = 0.6;

/**
 * Turns the thumb position into a front wheel angle.
 *
 * On a real car the front wheels swing into the slide by themselves and the
 * driver leans against that. A touch screen can't push back, so this does it.
 * It only moves the steering wheel: the physics are the same at every setting.
 */
export function steerAngle(car: Car, input: number): number {
  const t = car.tuning;
  const lock = (t.steerLock * Math.PI) / 180;
  const forward = car.forwardSpeed;
  const speed = car.speed;

  // `align` nears 1 quickly: even partial help must mostly cancel the front tires'
  // slide, or what is left keeps pushing the car deeper into the drift.
  const align = 1 - (1 - t.assist) ** 2;

  // With help on, the thumb only leans against the wheel, so it needs less reach at
  // speed. With help off it has to reach full lock to catch a slide.
  const floor = 1 - 0.86 * align;
  let target = input * lock * (floor + (1 - floor) / (1 + (speed / 6) ** 2));

  if (forward > 1) {
    const fade = clamp((speed - 3) / 5, 0, 1);
    const slide = Math.atan2(car.leftSpeed + car.yawRate * car.wheels[0].x, forward);
    // How fast the drift angle is growing: yaw beyond what the curved path explains.
    const growth = car.yawRate - car.rollAcc / Math.max(speed, 5);
    target += fade * (align * slide - t.assist * ANGLE_DAMPING * growth);
    // Past a comfortable angle, lean back towards the exit.
    const excess = Math.max(0, Math.abs(car.driftAngle) - DEEP_ANGLE);
    target -= fade * t.assist * 0.8 * Math.sign(car.driftAngle) * excess;
  }
  target = clamp(target, -lock, lock);
  const max = ((t.steerSpeed * Math.PI) / 180) * STEP;
  return car.steer + clamp(target - car.steer, -max, max);
}
