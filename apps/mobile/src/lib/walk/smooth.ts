/**
 * Finds where someone really walked in a stretch of GPS fixes.
 *
 * A fix is off by several metres, and the error wanders slowly, so adding up the steps between fixes
 * counts the wandering as walking. This runs a constant-velocity Kalman filter over the stretch and then
 * goes back over it, so that later fixes correct earlier ones. A phone that reports no speed is standing
 * still: that comes from the satellites' Doppler shift and is far steadier than the position.
 */
import type { RawTrackPoint } from './types.ts';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;

/** How quickly a walker changes speed or direction, as acceleration noise (m²/s³). */
const AGILITY = 0.06;
/** Above this speed (m/s) someone rides, and brakes and turns harder the faster it goes. */
const RIDE_AGILITY_MPS = 4;
/** One fix after the other shares most of its error, so each counts for less than its accuracy says. */
const SHARED_ERROR = 5;
/** Accuracy is the radius that holds 68% of the fixes, which is 1.5 standard deviations per axis. */
const RADIUS_TO_SIGMA = 1.5;
const UNKNOWN_ACCURACY_M = 10;
const BEST_ACCURACY_M = 3;
/** Reported speeds below this mean standing still, give or take STILL_SIGMA (m/s). */
const STILL_SPEED_MPS = 0.4;
const STILL_SIGMA = 0.35;
/**
 * Some phones report a speed of 0 all the time. Someone who got this fast (m/s) from STILL_CHECK_MS before
 * a fix to as long after it, and this many times the accuracy away, is walking whatever the phone says.
 */
const STILL_CHECK_MS = 15_000;
const STILL_CHECK_MPS = 0.8;
const STILL_CHECK_RADII = 2.5;

export interface SmoothPoint {
  lat: number;
  lng: number;
  /** Speed along the smoothed path (m/s). */
  speedMps: number;
}

/** One axis: position and speed, their covariance, and what the backward pass needs. */
class Axis {
  x = 0;
  v = 0;
  pxx = 0;
  pxv = 0;
  /** The first fix says nothing about the speed. */
  pvv = 10;
  readonly after: Float64Array;
  readonly before: Float64Array;

  constructor(size: number) {
    this.after = new Float64Array(size * 5);
    this.before = new Float64Array(size * 5);
  }
  private keep(into: Float64Array, i: number): void {
    into.set([this.x, this.v, this.pxx, this.pxv, this.pvv], i * 5);
  }
  begin(position: number, variance: number): void {
    this.x = position;
    this.pxx = variance;
    this.keep(this.after, 0);
  }
  predict(i: number, dt: number, agility: number): void {
    this.x += this.v * dt;
    this.pxx += dt * (2 * this.pxv + dt * this.pvv) + (agility * dt ** 3) / 3;
    this.pxv += dt * this.pvv + (agility * dt * dt) / 2;
    this.pvv += agility * dt;
    this.keep(this.before, i);
  }
  seePosition(position: number, variance: number): void {
    const s = this.pxx + variance;
    const gx = this.pxx / s;
    const gv = this.pxv / s;
    const off = position - this.x;
    this.x += gx * off;
    this.v += gv * off;
    this.pvv -= gv * this.pxv;
    this.pxv -= gx * this.pxv;
    this.pxx -= gx * this.pxx;
  }
  seeStill(): void {
    const s = this.pvv + STILL_SIGMA ** 2;
    const gx = this.pxv / s;
    const gv = this.pvv / s;
    this.x -= gx * this.v;
    this.v -= gv * this.v;
    this.pxx -= gx * this.pxv;
    this.pxv -= gx * this.pvv;
    this.pvv -= gv * this.pvv;
  }
  done(i: number): void {
    this.keep(this.after, i);
  }
  /** Rauch-Tung-Striebel: leaves the smoothed position and speed in `after`. */
  goBack(times: Float64Array): void {
    const { after, before } = this;
    for (let i = times.length - 2; i >= 0; i--) {
      const a = i * 5;
      const n = a + 5;
      const dt = times[i + 1] - times[i];
      const [pxx, pxv, pvv] = [after[a + 2], after[a + 3], after[a + 4]];
      const [nxx, nxv, nvv] = [before[n + 2], before[n + 3], before[n + 4]];
      const det = nxx * nvv - nxv * nxv;
      if (!(det > 0)) continue;
      // Gain: covariance now, moved ahead, over the covariance expected at the next fix.
      const cxx = pxx + dt * pxv;
      const cvx = pxv + dt * pvv;
      const gxx = (cxx * nvv - pxv * nxv) / det;
      const gxv = (pxv * nxx - cxx * nxv) / det;
      const gvx = (cvx * nvv - pvv * nxv) / det;
      const gvv = (pvv * nxx - cvx * nxv) / det;
      const dx = after[n] - before[n];
      const dv = after[n + 1] - before[n + 1];
      after[a] += gxx * dx + gxv * dv;
      after[a + 1] += gvx * dx + gvv * dv;
    }
  }
}

/** The fixes must be in order of time, without a pause in between. Returns one point for each. */
export function smoothStretch(fixes: readonly RawTrackPoint[]): SmoothPoint[] {
  const size = fixes.length;
  if (size === 0) return [];
  const { lat: lat0, lng: lng0 } = fixes[0];
  const northM = DEG_TO_RAD * EARTH_RADIUS_M;
  const eastM = northM * Math.max(0.01, Math.cos(lat0 * DEG_TO_RAD));
  const times = new Float64Array(size);
  const east = new Axis(size);
  const north = new Axis(size);

  let before = 0;
  let after = 0;

  for (let i = 0; i < size; i++) {
    const fix = fixes[i];
    while (fixes[before].timeMs < fix.timeMs - STILL_CHECK_MS) before++;
    while (after + 1 < size && fixes[after + 1].timeMs <= fix.timeMs + STILL_CHECK_MS) after++;
    times[i] = (fix.timeMs - fixes[0].timeMs) / 1000;
    const accuracy = fix.accuracyM != null && Number.isFinite(fix.accuracyM) ? fix.accuracyM : UNKNOWN_ACCURACY_M;
    const variance = (Math.max(BEST_ACCURACY_M, accuracy) / RADIUS_TO_SIGMA) ** 2 * SHARED_ERROR;
    const x = (fix.lng - lng0) * eastM;
    const y = (fix.lat - lat0) * northM;
    if (i === 0) {
      east.begin(x, variance);
      north.begin(y, variance);
    } else {
      const dt = times[i] - times[i - 1];
      const agility = AGILITY * Math.max(1, Math.hypot(east.v, north.v) / RIDE_AGILITY_MPS) ** 2;
      east.predict(i, dt, agility);
      north.predict(i, dt, agility);
      east.seePosition(x, variance);
      north.seePosition(y, variance);
    }
    // Only standing still: a walking speed says nothing about the direction, and guessing it cuts corners.
    if (fix.speedMps != null && fix.speedMps >= 0 && fix.speedMps < STILL_SPEED_MPS) {
      const [a, b] = [fixes[before], fixes[after]];
      const moved = Math.hypot((b.lng - a.lng) * eastM, (b.lat - a.lat) * northM);
      const walked = Math.max((STILL_CHECK_MPS * (b.timeMs - a.timeMs)) / 1000, STILL_CHECK_RADII * accuracy);
      if (moved <= walked) {
        east.seeStill();
        north.seeStill();
      }
    }
    east.done(i);
    north.done(i);
  }
  east.goBack(times);
  north.goBack(times);

  return fixes.map((_, i) => ({
    lat: lat0 + north.after[i * 5] / northM,
    lng: lng0 + east.after[i * 5] / eastM,
    speedMps: Math.hypot(east.after[i * 5 + 1], north.after[i * 5 + 1]),
  }));
}
