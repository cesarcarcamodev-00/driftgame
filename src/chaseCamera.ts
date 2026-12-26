import * as THREE from 'three';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface Pose { x: number; z: number; heading: number }

/**
 * Sits behind the car but turns partly towards where it is going, so a drift
 * shows the side of the car and the road ahead at the same time.
 */
export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 1500);
  private yaw = 0;
  private fast = 0;

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  snap(heading: number) {
    this.yaw = heading;
    this.fast = 0;
  }

  update(pose: Pose, vx: number, vz: number, dt: number) {
    const speed = Math.hypot(vx, vz);
    const travel = wrap(Math.atan2(vx, vz) - pose.heading);
    // Ignore travel direction when slow, reversing or spinning, where it would whip round.
    const moving = Math.min(1, Math.max(0, (speed - 3) / 6));
    const ahead = Math.min(1, Math.max(0, (2.4 - Math.abs(travel)) / 0.8));
    const aim = pose.heading + travel * 0.55 * moving * ahead;
    this.yaw += wrap(aim - this.yaw) * (1 - Math.exp(-6 * dt));
    this.fast += (Math.min(1, speed / 40) - this.fast) * (1 - Math.exp(-3 * dt));

    const portrait = this.camera.aspect < 1;
    const dist = (portrait ? 7.4 : 5.6) + this.fast * 1.3;
    const height = portrait ? 3.1 : 2.05;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    this.camera.position.set(pose.x - sin * dist, height, pose.z - cos * dist);
    // On a tall screen, aim low so the car sits above the pedals.
    this.camera.lookAt(pose.x + sin * 3.5, portrait ? -0.9 : 0.85, pose.z + cos * 3.5);
    this.camera.fov = (portrait ? 68 : 58) + this.fast * 14;
    this.camera.updateProjectionMatrix();
  }
}
