type OrientationPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Reports the phone's deviation from upright portrait, in degrees (null when unavailable). */
export function watchTilt(cb: (deg: number | null) => void): () => void {
  const handler = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) cb(null);
    else cb(Math.max(Math.abs(e.beta - 90), Math.abs(e.gamma)));
  };
  let stopped = false;
  const start = () => {
    if (!stopped) window.addEventListener('deviceorientation', handler);
  };
  const ctor = (window as unknown as { DeviceOrientationEvent?: OrientationPermission }).DeviceOrientationEvent;
  if (ctor?.requestPermission) {
    ctor.requestPermission().then((r) => { if (r === 'granted') start(); else cb(null); }, () => cb(null));
  } else {
    start();
  }
  return () => {
    stopped = true;
    window.removeEventListener('deviceorientation', handler);
  };
}
