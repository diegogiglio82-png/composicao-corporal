import { bodyAxis, findLevels, LM } from './levels';
import { bandWidths, median, runAt, silhouetteExtent } from './mask';
import { bodyScale, cmPerPxWall, estimatedHeightCm, quadSidesPx } from './scale';
import type { Landmark, Landmarks, Levels, Mask, QcFlag, Quad, Setup, Sex } from './types';

export interface PhotoInput {
  photoId: string; view: 'front' | 'side'; mask: Mask; landmarks: Landmarks;
  a4: Quad | null; phoneTiltDeg: number | null;
}
export interface PhotoContext {
  sex: Sex; heightCm: number; setup: Setup; waistRatio: number;
  referenceA4LongPx: number | null; travel: boolean;
}
export interface PhotoMeasure {
  photoId: string; view: 'front' | 'side'; levels: Levels | null; cmPerPx: number | null;
  neckCm: number | null; waistCm: number | null; hipCm: number | null; // largura (frente) ou profundidade (perfil)
  flags: QcFlag[]; valid: boolean;
}

const MIN_VISIBILITY = 0.5;
const A4_SIZE_TOL = 0.03;
const A4_SIZE_TOL_TRAVEL = 0.15;
const HEIGHT_TOL = 0.02;
const MAX_POSE_TILT_DEG = 3;
const MAX_SIDE_SHOULDER_RATIO = 0.6;
const MAX_PHONE_TILT_DEG = 2;
const MAX_MASK_IRREGULARITY = 0.08;
const HALF_BAND_CM = 0.5;

/** Flags that only warn; every other flag makes the photo invalid. */
const WARNING_FLAGS: ReadonlySet<QcFlag> = new Set<QcFlag>(['a4_missing', 'mask_irregular']);

const REQUIRED_LANDMARKS = [
  LM.nose, LM.shoulderL, LM.shoulderR, LM.hipL, LM.hipR, LM.ankleL, LM.ankleR,
];

/** Angle of the line a-b relative to the horizontal, in degrees (0..90). */
function lineTiltDeg(a: Landmark, b: Landmark): number {
  return (Math.atan2(Math.abs(b.y - a.y), Math.abs(b.x - a.x)) * 180) / Math.PI;
}

function wristTouchesBody(mask: Mask, wrist: Landmark | undefined, cx: number): boolean {
  if (!wrist) return false;
  const run = runAt(mask, wrist.y, cx);
  if (!run) return false;
  const col = Math.round(wrist.x);
  return col >= run.left && col <= run.right;
}

export function measurePhoto(input: PhotoInput, ctx: PhotoContext): PhotoMeasure {
  const { photoId, view, mask, landmarks, a4, phoneTiltDeg } = input;
  const flags: QcFlag[] = [];
  const noPerson = (cmPerPx: number | null): PhotoMeasure => ({
    photoId, view, levels: null, cmPerPx, neckCm: null, waistCm: null, hipCm: null,
    flags: [...flags, 'no_person'], valid: false,
  });

  const extent = silhouetteExtent(mask);
  const landmarksVisible = REQUIRED_LANDMARKS.every(
    (i) => landmarks[i] !== undefined && landmarks[i].visibility >= MIN_VISIBILITY,
  );
  if (!extent || !landmarksVisible) return noPerson(null);

  // Scale: A4 on the wall projected to the body plane, else the user's height.
  let cmPerPx: number;
  if (a4) {
    cmPerPx = bodyScale(cmPerPxWall(a4), ctx.setup);
    if (ctx.referenceA4LongPx !== null) {
      const tol = ctx.travel ? A4_SIZE_TOL_TRAVEL : A4_SIZE_TOL;
      if (Math.abs(quadSidesPx(a4).longPx / ctx.referenceA4LongPx - 1) > tol) flags.push('a4_size');
    }
    const estimated = estimatedHeightCm(mask, cmPerPx);
    if (estimated === null || Math.abs(estimated / ctx.heightCm - 1) > HEIGHT_TOL) flags.push('height');
  } else {
    // Height check skipped: it would be tautological with a height-based scale.
    cmPerPx = ctx.heightCm / (extent.bottom - extent.top + 1);
    flags.push('a4_missing');
  }

  const axis = bodyAxis(landmarks);
  if (view === 'front') {
    if (
      lineTiltDeg(landmarks[LM.shoulderL], landmarks[LM.shoulderR]) > MAX_POSE_TILT_DEG ||
      lineTiltDeg(landmarks[LM.hipL], landmarks[LM.hipR]) > MAX_POSE_TILT_DEG
    ) flags.push('tilt_pose');
    if (
      wristTouchesBody(mask, landmarks[LM.wristL], axis.cx) ||
      wristTouchesBody(mask, landmarks[LM.wristR], axis.cx)
    ) flags.push('arms_touching');
  } else {
    const shoulderSpread = Math.abs(landmarks[LM.shoulderL].x - landmarks[LM.shoulderR].x);
    const neckSpan = axis.shoulderY - axis.mouthY;
    if (!(neckSpan > 0) || shoulderSpread / neckSpan > MAX_SIDE_SHOULDER_RATIO) flags.push('side_rotated');
  }

  if (phoneTiltDeg !== null && phoneTiltDeg > MAX_PHONE_TILT_DEG) flags.push('phone_tilt');

  let levels: Levels;
  try {
    levels = findLevels(mask, landmarks, ctx.sex, ctx.waistRatio);
  } catch {
    return noPerson(cmPerPx);
  }

  const halfBandPx = HALF_BAND_CM / cmPerPx;
  const widthsPx: number[] = [];
  let irregular = false;
  for (const y of [levels.neckY, levels.waistY, levels.hipY]) {
    const widths = bandWidths(mask, y, halfBandPx, axis.cx);
    if (widths.length === 0) return noPerson(cmPerPx);
    const med = median(widths);
    if ((Math.max(...widths) - Math.min(...widths)) / med > MAX_MASK_IRREGULARITY) irregular = true;
    widthsPx.push(med);
  }
  if (irregular) flags.push('mask_irregular');

  const [neckPx, waistPx, hipPx] = widthsPx;
  return {
    photoId, view, levels, cmPerPx,
    neckCm: neckPx * cmPerPx, waistCm: waistPx * cmPerPx, hipCm: hipPx * cmPerPx,
    flags, valid: flags.every((f) => WARNING_FLAGS.has(f)),
  };
}
