import * as THREE from 'three';
import './style.css';
import { Car, REDLINE, STEP } from './car';
import { CarModel } from './carModel';
import { ChaseCamera } from './chaseCamera';
import { steerAngle } from './driver';
import { Input } from './input';
import { buildPanel, loadTuning } from './panel';
import { SkidMarks } from './skidmarks';
import { PAD_X, PAD_Z, World } from './world';

const el = (id: string) => document.getElementById(id)!;
const START = { x: 0, z: -80, heading: 0 };

function createRenderer() {
  try {
    return new THREE.WebGLRenderer({ canvas: el('view') as HTMLCanvasElement, antialias: true, powerPreference: 'high-performance' });
  } catch {
    el('error').hidden = false;
    return null;
  }
}

function start(renderer: THREE.WebGLRenderer) {
  const tuning = loadTuning();
  const car = new Car(tuning);
  const world = new World(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const model = new CarModel();
  const skids = new SkidMarks();
  const chase = new ChaseCamera();
  world.scene.add(model.root, skids.mesh);

  let previous = { ...START };
  function reset() {
    car.reset(START.x, START.z, START.heading);
    previous = { ...START };
    world.resetCones();
    skids.clear();
    chase.snap(START.heading);
  }

  const input = new Input(reset);
  buildPanel(tuning, () => input.release());
  el('reset').addEventListener('click', (e) => {
    reset();
    (e.currentTarget as HTMLElement).blur();
  });

  let pixelRatio = Math.min(devicePixelRatio, 2);
  function resize() {
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(innerWidth, innerHeight, false);
    chase.resize(innerWidth / innerHeight);
  }
  addEventListener('resize', resize);
  resize();
  reset();

  const hud = { angle: el('angle'), speed: el('speed'), gear: el('gear'), rpm: el('rpm') };
  let last = performance.now();
  let pending = 0;
  let slowFrames = 0;

  function frame(now: number) {
    requestAnimationFrame(frame);
    const elapsed = (now - last) / 1000;
    last = now;
    // After a long pause (tab hidden), carry on rather than catch up.
    const dt = Math.min(0.1, Math.max(0, elapsed));

    // Physics always advances in equal steps, so handling is the same at any frame rate.
    const controls = input.read(dt);
    pending += dt;
    while (pending >= STEP) {
      pending -= STEP;
      previous = { x: car.x, z: car.z, heading: car.heading };
      car.step({ ...controls, steer: steerAngle(car, controls.steer) });
      car.collideWalls(PAD_X, PAD_Z);
      skids.update(car);
    }
    const mix = pending / STEP;
    const pose = {
      x: previous.x + (car.x - previous.x) * mix,
      z: previous.z + (car.z - previous.z) * mix,
      heading: previous.heading + (car.heading - previous.heading) * mix,
    };

    world.updateCones(car, dt);
    model.root.position.set(pose.x, 0, pose.z);
    model.root.rotation.y = pose.heading;
    const slowing = car.gear < 0 ? controls.throttle : controls.brake;
    model.update(car, dt, slowing > 0 || controls.handbrake);
    chase.update(pose, car.vx, car.vz, dt);

    hud.angle.textContent = `${Math.abs(Math.round((car.driftAngle * 180) / Math.PI))}°`;
    hud.speed.textContent = String(Math.round(car.speed * 3.6));
    hud.gear.textContent = car.gear < 0 ? 'R' : String(car.gear + 1);
    hud.rpm.style.transform = `scaleX(${Math.min(1, car.rpm / REDLINE)})`;
    hud.rpm.classList.toggle('red', car.rpm > REDLINE * 0.93);

    renderer.render(world.scene, chase.camera);

    // Slow phone: trade sharpness for smoothness once frames keep missing 45 fps.
    slowFrames = elapsed > 1 / 45 && elapsed < 0.25 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    if (slowFrames > 60 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio - 0.5);
      slowFrames = 0;
      resize();
    }
  }
  requestAnimationFrame(frame);
}

const renderer = createRenderer();
if (renderer) start(renderer);
