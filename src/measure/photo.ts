import { bodyAxis, findLevels, LM, moreVisible } from './levels';
import { bandWidths, median, runAt, silhouetteExtent } from './mask';
import { a4HorizontalPx, bodyScale, cmPerPxWall, cmPerPxWallVertical, estimatedHeightCm, quadSidesPx } from './scale';
import type { Landmark, Landmarks, Levels, Mask, QcFlag, Quad, Setup, Sex } from './types';

export interface PhotoInput {
  photoId: string; view: 'front' | 'side'; mask: Mask; landmarks: Landmarks;
  a4: Quad | null; phoneTiltDeg: number | null;
}
export interface PhotoContext {
  sex: Sex; heightCm: number; setup: Setup; waistRatio: number;
  referenceA4LongPx: number | null; travel: boolean;
}
export type ScaleSource = 'a4' | 'height';
export interface PhotoMeasure {
  photoId: string; view: 'front' | 'side'; levels: Levels | null; cmPerPx: number | null;
  neckCm: number | null; waistCm: number | null; hipCm: number | null; // largura (frente) ou profundidade (perfil)
  flags: QcFlag[]; valid: boolean;
  /** Where the scale came from: the A4 sheet, or the user's height when there is no A4. */
  scaleSource: ScaleSource;
  /** A4 sides in normalized-photo px (null without A4). */
  a4LongPx: number | null; a4ShortPx: number | null;
  /** Silhouette height with the A4 scale (null without A4: it would just echo the user's height). */
  estimatedHeightCm: number | null;
  /** Why the photo could not be analysed (e.g. the model threw). */
  reason?: string;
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
const WARNING_FLAGS: ReadonlySet<QcFlag> = new Set<QcFlag>(['a4_missing', 'mask_irregular', 'height']);

const LANDMARK_PAIRS = [[LM.shoulderL, LM.shoulderR], [LM.hipL, LM.hipR], [LM.ankleL, LM.ankleR]] as const;

const isVisible = (l: Landmark | undefined): l is Landmark => l !== undefined && l.visibility >= MIN_VISIBILITY;

/**
 * Nose plus shoulders, hips and ankles. Front: both of each pair. Side: the far side is often
 * hidden, so only the more visible landmark of each pair must be visible.
 */
function requiredLandmarksVisible(lm: Landmarks, view: 'front' | 'side'): boolean {
  if (!isVisible(lm[LM.nose])) return false;
  return LANDMARK_PAIRS.every(([l, r]) => {
    if (lm[l] === undefined || lm[r] === undefined) return false;
    return view === 'side' ? isVisible(moreVisible(lm[l], lm[r])) : isVisible(lm[l]) && isVisible(lm[r]);
  });
}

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
  const scaleSource: ScaleSource = a4 ? 'a4' : 'height';
  const sides = a4 ? quadSidesPx(a4) : null;
  const scaleInfo = {
    scaleSource, a4LongPx: sides?.longPx ?? null, a4ShortPx: sides?.shortPx ?? null,
    estimatedHeightCm: null as number | null,
  };
  const noPerson = (cmPerPx: number | null): PhotoMeasure => ({
    photoId, view, levels: null, cmPerPx, neckCm: null, waistCm: null, hipCm: null,
    flags: [...flags, 'no_person'], valid: false, ...scaleInfo,
  });

  const extent = silhouetteExtent(mask);
  if (!extent || !requiredLandmarksVisible(landmarks, view)) return noPerson(null);

  // Scale: A4 on the wall projected to the body plane, else the user's height.
  let cmPerPx: number;
  if (a4 && sides) {
    cmPerPx = bodyScale(cmPerPxWall(a4), ctx.setup);
    if (ctx.referenceA4LongPx !== null) {
      const tol = ctx.travel ? A4_SIZE_TOL_TRAVEL : A4_SIZE_TOL;
      if (Math.abs(a4HorizontalPx(a4) / ctx.referenceA4LongPx - 1) > tol) flags.push('a4_size');
    }
    // Warning only: a mismatch hints at a wrong distance or a bad mask, but does not void the photo.
    // Height is vertical: use the sheet's vertical scale, foreshortened like the body by pitch.
    const estimated = estimatedHeightCm(mask, bodyScale(cmPerPxWallVertical(a4), ctx.setup));
    scaleInfo.estimatedHeightCm = estimated;
    if (estimated === null || Math.abs(estimated / ctx.heightCm - 1) > HEIGHT_TOL) flags.push('height');
  } else {
    // Height check skipped: it would be tautological with a height-based scale.
    cmPerPx = ctx.heightCm / (extent.bottom - extent.top + 1);
    flags.push('a4_missing');
  }

  const axis = bodyAxis(landmarks, view);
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
    levels = findLevels(mask, landmarks, ctx.sex, ctx.waistRatio, view);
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
    flags, valid: flags.every((f) => WARNING_FLAGS.has(f)), ...scaleInfo,
  };
}
