type MotionPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

const RAD_TO_DEG = 180 / Math.PI;
/** Samples averaged before computing the tilt (smooths hand/tripod jitter). */
const SMOOTHING_SAMPLES = 5;

/**
 * Deviation of the phone from upright portrait, in degrees, from the gravity vector in device
 * coordinates (x = right, y = up the screen, z = out of the screen). Roll = rotation in the
 * screen plane, pitch = leaning towards/away; the result is the larger of the two. The sign
 * of `ay` is ignored (platforms disagree on it, and an upside-down phone is still level).
 */
export function tiltFromGravity(ax: number, ay: number, az: number): number {
  const roll = Math.atan2(ax, Math.abs(ay)) * RAD_TO_DEG;
  const pitch = Math.atan2(az, Math.hypot(ax, ay)) * RAD_TO_DEG;
  return Math.max(Math.abs(roll), Math.abs(pitch));
}

/**
 * Reports the phone's deviation from upright portrait, in degrees (null when unavailable),
 * from `devicemotion` gravity averaged over the last few samples.
 */
export function watchTilt(cb: (deg: number | null) => void): () => void {
  const recent: [number, number, number][] = [];
  const handler = (e: DeviceMotionEvent) => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x === null || g.y === null || g.z === null) {
      recent.length = 0;
      cb(null);
      return;
    }
    recent.push([g.x, g.y, g.z]);
    if (recent.length > SMOOTHING_SAMPLES) recent.shift();
    const mean = (i: 0 | 1 | 2) => recent.reduce((s, v) => s + v[i], 0) / recent.length;
    // Average |ay| so that sign flips between samples do not cancel out.
    const ay = recent.reduce((s, v) => s + Math.abs(v[1]), 0) / recent.length;
    cb(tiltFromGravity(mean(0), ay, mean(2)));
  };
  let stopped = false;
  const start = () => {
    if (!stopped) window.addEventListener('devicemotion', handler);
  };
  const ctor = (window as unknown as { DeviceMotionEvent?: MotionPermission }).DeviceMotionEvent;
  if (ctor?.requestPermission) {
    ctor.requestPermission().then((r) => { if (r === 'granted') start(); else cb(null); }, () => cb(null));
  } else if (ctor) {
    start();
  } else {
    cb(null);
  }
  return () => {
    stopped = true;
    window.removeEventListener('devicemotion', handler);
  };
}
