import { ASSIST_PRESETS, DEFAULTS, SLIDERS, type Tuning } from './params';

const KEY = 'driftgame.tuning';
const el = (id: string) => document.getElementById(id)!;

/** Saved tuning, ignoring anything missing or out of range. */
export function loadTuning(): Tuning {
  const tuning = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const s of SLIDERS) {
      const v = saved?.[s.key];
      if (typeof v === 'number' && v >= s.min && v <= s.max) tuning[s.key] = v;
    }
  } catch {
    // Private browsing or damaged data: play with the defaults.
  }
  return tuning;
}

/** Builds the sliders. They write straight into `tuning`, which the car reads live. */
export function buildPanel(tuning: Tuning, onToggle: () => void) {
  const panel = el('panel');
  const toggle = el('tune');

  const rows = SLIDERS.map((spec) => {
    const row = document.createElement('div');
    row.className = 'row';
    const label = document.createElement('label');
    label.htmlFor = `t-${spec.key}`;
    label.textContent = spec.label;
    const value = document.createElement('output');
    value.htmlFor.add(`t-${spec.key}`);
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', id: `t-${spec.key}`, min: spec.min, max: spec.max, step: spec.step });
    const hint = document.createElement('small');
    hint.id = `h-${spec.key}`;
    hint.textContent = spec.hint;
    input.setAttribute('aria-describedby', hint.id);
    input.addEventListener('input', () => {
      tuning[spec.key] = Number(input.value);
      changed();
    });
    row.append(label, value, input, hint);
    return { spec, row, value, input };
  });
  el('sliders').append(...rows.map((r) => r.row));

  const presets = Object.entries(ASSIST_PRESETS).map(([name, values]) => {
    const button = document.createElement('button');
    button.id = `p-${name}`;
    button.textContent = name;
    button.addEventListener('click', () => {
      Object.assign(tuning, values);
      changed();
    });
    return { button, values };
  });
  el('presets').append(...presets.map((p) => p.button));

  function render() {
    for (const { spec, value, input } of rows) {
      input.value = String(tuning[spec.key]);
      value.textContent = spec.format(tuning[spec.key]);
    }
    for (const { button, values } of presets) {
      const active = (Object.keys(values) as (keyof typeof values)[]).every((k) => tuning[k] === values[k]);
      button.setAttribute('aria-pressed', String(active));
    }
  }
  function changed() {
    render();
    try {
      localStorage.setItem(KEY, JSON.stringify(tuning));
    } catch {
      // Not saved, but the change still applies.
    }
  }
  function open(show: boolean) {
    panel.hidden = !show;
    document.body.classList.toggle('tuning', show);
    toggle.setAttribute('aria-expanded', String(show));
    onToggle();
    // Hand the keyboard back to the car.
    if (!show) toggle.blur();
  }

  toggle.addEventListener('click', () => open(panel.hidden === true));
  el('close').addEventListener('click', () => open(false));
  addEventListener('keydown', (e) => e.key === 'Escape' && !panel.hidden && open(false));
  el('defaults').addEventListener('click', () => {
    Object.assign(tuning, DEFAULTS);
    changed();
  });
  render();
}
