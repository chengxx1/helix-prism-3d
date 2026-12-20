import * as THREE from 'three';

export type Easing = (t: number) => number;

export const easeInQuad: Easing = (t) => t * t;
export const easeOutCubic: Easing = (t) => 1 - Math.pow(1 - t, 3);
export const easeOutBack: Easing = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

interface ActiveTween {
  id: string;
  elapsed: number;
  duration: number;
  easing: Easing;
  onUpdate: (value: number) => void;
  onComplete?: () => void;
}

export class TweenManager {
  private readonly tweens: ActiveTween[] = [];

  public tween(
    durationSec: number,
    onUpdate: (value: number) => void,
    easing: Easing = easeOutCubic,
    onComplete?: () => void,
    id = '',
  ): void {
    if (id) {
      for (let i = this.tweens.length - 1; i >= 0; i -= 1) {
        if (this.tweens[i].id === id) {
          this.tweens.splice(i, 1);
        }
      }
    }
    this.tweens.push({
      id,
      elapsed: 0,
      duration: Math.max(0.001, durationSec),
      easing,
      onUpdate,
      onComplete,
    });
  }

  public clear(): void {
    this.tweens.length = 0;
  }

  public update(realDelta: number): void {
    for (let i = this.tweens.length - 1; i >= 0; i -= 1) {
      const t = this.tweens[i];
      t.elapsed += realDelta;
      const k = Math.min(t.elapsed / t.duration, 1);
      t.onUpdate(t.easing(k));
      if (t.elapsed >= t.duration) {
        t.onComplete?.();
        this.tweens.splice(i, 1);
      }
    }
  }
}

/**
 * Deterministic trauma^2 camera shake rig (runs on real time, decays cleanly to zero).
 */
export class ShakeRig {
  private trauma = 0;
  private time = 0;
  private readonly decay = 1.85;
  private readonly maxOffset = 0.52;
  private readonly maxRoll = 0.055;

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  public reset(): void {
    this.trauma = 0;
  }

  public update(realDelta: number, camera: THREE.PerspectiveCamera): void {
    this.time += realDelta;
    if (this.trauma <= 0) return;
    this.trauma = Math.max(0, this.trauma - this.decay * realDelta);
    if (this.trauma <= 0.0001) {
      this.trauma = 0;
      return;
    }
    const shake = this.trauma * this.trauma;
    const t = this.time * 34;
    const ox = (Math.sin(t * 1.7) * 0.65 + Math.sin(t * 3.1) * 0.35) * this.maxOffset * shake;
    const oy = (Math.sin(t * 2.3 + 1.1) * 0.65 + Math.cos(t * 3.7) * 0.35) * this.maxOffset * shake;
    const rz = Math.sin(t * 1.3 + 2.4) * this.maxRoll * shake;
    camera.position.x += ox;
    camera.position.y += oy;
    camera.rotation.z += rz;
  }
}

/**
 * Single-owner hitstop controller that preserves overlapping hit deadlines and restores timeScale cleanly.
 */
export class HitstopController {
  private remaining = 0;
  private timeScale = 1;

  public trigger(durationMs: number, slowScale = 0.05): void {
    if (durationMs <= 0) return;
    const sec = durationMs / 1000;
    this.remaining = Math.max(this.remaining, sec);
    this.timeScale = Math.min(this.timeScale, Math.max(0, slowScale));
  }

  public reset(): void {
    this.remaining = 0;
    this.timeScale = 1;
  }

  public getScale(realDelta: number): number {
    if (this.remaining <= 0) return 1;
    this.remaining -= realDelta;
    if (this.remaining <= 0) {
      this.remaining = 0;
      this.timeScale = 1;
      return 1;
    }
    return this.timeScale;
  }
}

/**
 * Additive camera FOV punch that decays exponentially back to baseFov.
 */
export class FovPunchController {
  private punch = 0;
  private sustainedBonus = 0;
  private currentSustained = 0;

  public addPunch(degrees: number): void {
    this.punch = Math.min(11, this.punch + Math.max(0, degrees));
  }

  public setSustained(degrees: number): void {
    this.sustainedBonus = degrees;
  }

  public reset(): void {
    this.punch = 0;
    this.sustainedBonus = 0;
    this.currentSustained = 0;
  }

  public apply(realDelta: number, camera: THREE.PerspectiveCamera, baseFov: number): void {
    if (this.punch > 0.001) {
      this.punch *= Math.exp(-realDelta / 0.22);
      if (this.punch < 0.001) this.punch = 0;
    }
    const lerpK = 1 - Math.exp(-realDelta * 7.5);
    this.currentSustained += (this.sustainedBonus - this.currentSustained) * lerpK;

    const targetFov = baseFov + this.punch + this.currentSustained;
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }
  }
}
