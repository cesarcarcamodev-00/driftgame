/** Collects touch and keyboard input into one set of pedal and steering values. */
export interface DriverInput {
  /** -1 (right) to 1 (left). */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
  clutch: boolean;
}

/** Thumb travel in CSS pixels from centre to full steering. */
const THUMB_RANGE = 72;
const DRIVE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space', 'KeyC'];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const el = (id: string) => document.getElementById(id)!;

export class Input {
  private keys = new Set<string>();
  private keySteer = 0;
  private keyGas = 0;
  private touchSteer = 0;
  private touchGas = 0;
  private held = { brake: false, handbrake: false, clutch: false };
  private releases: (() => void)[] = [];

  constructor(onReset: () => void) {
    this.bindSteering();
    this.bindGas();
    this.bindButton('brake', 'brake');
    this.bindButton('handbrake', 'handbrake');
    this.bindButton('clutch', 'clutch');

    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Arrows and Space work the tuning panel while it has focus. WASD still drives.
      const inPanel = e.target instanceof Element && e.target.closest('#panel');
      if (inPanel && (e.code.startsWith('Arrow') || e.code === 'Space')) return;
      if (e.code === 'KeyR' && !e.repeat) onReset();
      if (DRIVE_KEYS.includes(e.code)) {
        this.keys.add(e.code);
        e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => document.hidden && this.release());
    addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Let go of everything, so nothing sticks when the page loses focus. */
  release() {
    this.keys.clear();
    this.releases.forEach((f) => f());
  }

  read(dt: number): DriverInput {
    const on = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    const ease = (from: number, to: number, rate: number) => from + clamp(to - from, -rate * dt, rate * dt);
    this.keySteer = ease(this.keySteer, on('ArrowLeft', 'KeyA') - on('ArrowRight', 'KeyD'), 5);
    this.keyGas = ease(this.keyGas, on('ArrowUp', 'KeyW'), 6);
    return {
      steer: clamp(this.keySteer + this.touchSteer, -1, 1),
      throttle: Math.max(this.keyGas, this.touchGas),
      brake: this.held.brake || on('ArrowDown', 'KeyS') ? 1 : 0,
      handbrake: this.held.handbrake || on('Space') > 0,
      clutch: this.held.clutch || on('KeyC') > 0,
    };
  }

  /** Track one finger per control, so any mix of thumbs and fingers works. */
  private track(target: HTMLElement, down: (e: PointerEvent) => void, move: (e: PointerEvent) => void, up: () => void) {
    let id: number | null = null;
    const end = () => {
      if (id === null) return;
      id = null;
      target.classList.remove('on');
      up();
    };
    target.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId;
      target.setPointerCapture(id);
      target.classList.add('on');
      down(e);
    });
    target.addEventListener('pointermove', (e) => e.pointerId === id && move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      target.addEventListener(type, (e) => e.pointerId === id && end());
    }
    this.releases.push(end);
  }

  private bindSteering() {
    const knob = el('knob');
    let centre = 0;
    const show = () => {
      const travel = (el('track').clientWidth - knob.clientWidth) / 2;
      knob.style.transform = `translateX(${-this.touchSteer * travel}px)`;
    };
    this.track(
      el('steer'),
      // Wherever the thumb lands becomes the centre, so there is nothing to look for.
      (e) => (centre = e.clientX),
      (e) => {
        // If the thumb overshoots, drag the centre along so turning back responds at once.
        centre = clamp(centre, e.clientX - THUMB_RANGE, e.clientX + THUMB_RANGE);
        const raw = (centre - e.clientX) / THUMB_RANGE;
        // Finer control near the middle.
        this.touchSteer = raw * (0.6 + 0.4 * Math.abs(raw));
        show();
      },
      () => {
        this.touchSteer = 0;
        show();
      },
    );
  }

  private bindGas() {
    const pad = el('gas');
    const set = (e: PointerEvent) => {
      const box = pad.getBoundingClientRect();
      // The top fifth is already full throttle, and the bottom edge still gives some.
      this.touchGas = clamp((box.bottom - e.clientY) / (box.height * 0.8), 0.15, 1);
      pad.style.setProperty('--fill', `${this.touchGas * 100}%`);
    };
    this.track(pad, set, set, () => {
      this.touchGas = 0;
      pad.style.setProperty('--fill', '0%');
    });
  }

  private bindButton(id: string, key: keyof Input['held']) {
    const set = (v: boolean) => () => {
      this.held[key] = v;
    };
    this.track(el(id), set(true), () => {}, set(false));
  }
}
