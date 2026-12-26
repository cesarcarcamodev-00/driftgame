/** Everything the tuning panel can change, plus its slider ranges. */
export interface Tuning {
  power: number;
  gripFront: number;
  gripRear: number;
  slideGrip: number;
  diffLock: number;
  steerLock: number;
  frontWeight: number;
  transfer: number;
  assist: number;
  steerSpeed: number;
}

export const DEFAULTS: Tuning = {
  power: 380,
  gripFront: 1.25,
  gripRear: 1.15,
  slideGrip: 0.86,
  diffLock: 0.8,
  steerLock: 52,
  frontWeight: 0.53,
  transfer: 1,
  assist: 0.8,
  steerSpeed: 420,
};

export interface SliderSpec {
  key: keyof Tuning;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export const SLIDERS: SliderSpec[] = [
  { key: 'assist', label: 'Countersteer help', hint: 'How much the wheel follows the slide by itself', min: 0, max: 1, step: 0.05, format: pct },
  { key: 'steerSpeed', label: 'Steering speed', hint: 'How fast the front wheels can turn', min: 120, max: 900, step: 10, format: (v) => `${v}°/s` },
  { key: 'steerLock', label: 'Steering lock', hint: 'More lock saves bigger angles', min: 30, max: 65, step: 1, format: (v) => `${v}°` },
  { key: 'power', label: 'Engine power', hint: 'Peak horsepower', min: 120, max: 700, step: 10, format: (v) => `${v} hp` },
  { key: 'gripFront', label: 'Front grip', hint: 'Higher turns in harder', min: 0.6, max: 1.6, step: 0.02, format: (v) => v.toFixed(2) },
  { key: 'gripRear', label: 'Rear grip', hint: 'Lower slides sooner', min: 0.6, max: 1.6, step: 0.02, format: (v) => v.toFixed(2) },
  { key: 'slideGrip', label: 'Grip while sliding', hint: 'Lower makes the tires let go more suddenly', min: 0.6, max: 0.98, step: 0.01, format: pct },
  { key: 'diffLock', label: 'Differential lock', hint: 'Higher makes both rear wheels spin together', min: 0, max: 1, step: 0.05, format: pct },
  { key: 'frontWeight', label: 'Weight on front', hint: 'Share of the car’s weight over the front wheels', min: 0.42, max: 0.62, step: 0.01, format: pct },
  { key: 'transfer', label: 'Weight transfer', hint: 'How strongly load moves between the wheels', min: 0, max: 1.6, step: 0.05, format: pct },
];

/** Presets change the driver aids only, never the car's physics. */
export const ASSIST_PRESETS: Record<string, Pick<Tuning, 'assist' | 'steerSpeed'>> = {
  Casual: { assist: 1, steerSpeed: 560 },
  Street: { assist: 0.8, steerSpeed: 420 },
  Sim: { assist: 0, steerSpeed: 420 },
};
