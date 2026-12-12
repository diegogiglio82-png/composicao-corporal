import { ellipseCircumference } from './ellipse';
import { median } from './mask';
import { navyBodyFat } from './navy';
import type { PhotoContext, PhotoMeasure, ScaleSource } from './photo';

export interface SessionResult {
  widths: { neck: number; waist: number; hip: number };
  depths: { neck: number; waist: number; hip: number };
  circumferences: { neck: number; waist: number; hip: number };
  bodyFatRaw: number;
  usedPhotoIds: string[]; discardedPhotoIds: string[];
  sessionFlags: ('drift')[];
  /** Scale used per view: 'a4' when the median came from A4-scaled photos only. */
  scaleSource: { front: ScaleSource; side: ScaleSource };
}
export type SessionOutcome =
  | { ok: true; result: SessionResult }
  | { ok: false; reason: 'no_valid_front' | 'no_valid_side' };

type Triple = { neck: number; waist: number; hip: number };

const DRIFT_TOL = 0.04;
const DRIFT_WINDOW = 3;
const KEYS = ['neck', 'waist', 'hip'] as const;

interface MeasuredPhoto extends PhotoMeasure { neckCm: number; waistCm: number; hipCm: number }

const isMeasured = (p: PhotoMeasure): p is MeasuredPhoto =>
  p.valid && p.neckCm !== null && p.waistCm !== null && p.hipCm !== null;

/** Scale source of a measure; measures stored before the field existed are inferred from 'a4_missing'. */
export const scaleSourceOf = (p: PhotoMeasure): ScaleSource =>
  p.scaleSource ?? (p.flags.includes('a4_missing') ? 'height' : 'a4');

/** Photos of one view that enter the median: only the A4-scaled ones when there is any. */
function photosForView(measured: MeasuredPhoto[], view: 'front' | 'side'): { photos: MeasuredPhoto[]; source: ScaleSource } {
  const all = measured.filter((p) => p.view === view);
  const withA4 = all.filter((p) => scaleSourceOf(p) === 'a4');
  return withA4.length > 0 ? { photos: withA4, source: 'a4' } : { photos: all, source: 'height' };
}

function medianPerLevel(photos: MeasuredPhoto[]): Triple {
  return {
    neck: median(photos.map((p) => p.neckCm)),
    waist: median(photos.map((p) => p.waistCm)),
    hip: median(photos.map((p) => p.hipCm)),
  };
}

/**
 * Combines the photos of one session. `previous` is ordered most-recent-first;
 * drift compares each circumference with the mean of its first (up to) 3 entries.
 * Throws if the Navy formula cannot be computed from the measured circumferences.
 */
export function measureSession(photos: PhotoMeasure[], ctx: PhotoContext, previous: SessionResult[]): SessionOutcome {
  const measured = photos.filter(isMeasured);
  const front = photosForView(measured, 'front');
  const side = photosForView(measured, 'side');
  if (front.photos.length === 0) return { ok: false, reason: 'no_valid_front' };
  if (side.photos.length === 0) return { ok: false, reason: 'no_valid_side' };
  const usedIds = new Set([...front.photos, ...side.photos].map((p) => p.photoId));

  const widths = medianPerLevel(front.photos);
  const depths = medianPerLevel(side.photos);
  const circumferences: Triple = {
    neck: ellipseCircumference(widths.neck, depths.neck),
    waist: ellipseCircumference(widths.waist, depths.waist),
    hip: ellipseCircumference(widths.hip, depths.hip),
  };

  let bodyFatRaw: number;
  try {
    bodyFatRaw = navyBodyFat(
      ctx.sex, ctx.heightCm, circumferences.neck, circumferences.waist,
      ctx.sex === 'F' ? circumferences.hip : undefined,
    );
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Não foi possível calcular o % de gordura (pescoço ${circumferences.neck.toFixed(1)} cm, ` +
      `cintura ${circumferences.waist.toFixed(1)} cm, quadril ${circumferences.hip.toFixed(1)} cm): ${detail}`,
      { cause: err },
    );
  }

  const sessionFlags: SessionResult['sessionFlags'] = [];
  const recent = previous.slice(0, DRIFT_WINDOW);
  if (recent.length > 0) {
    const drifted = KEYS.some((k) => {
      const mean = recent.reduce((s, r) => s + r.circumferences[k], 0) / recent.length;
      return Math.abs(circumferences[k] / mean - 1) > DRIFT_TOL;
    });
    if (drifted) sessionFlags.push('drift');
  }

  return {
    ok: true,
    result: {
      widths, depths, circumferences, bodyFatRaw,
      usedPhotoIds: photos.filter((p) => usedIds.has(p.photoId)).map((p) => p.photoId),
      discardedPhotoIds: photos.filter((p) => !usedIds.has(p.photoId)).map((p) => p.photoId),
      sessionFlags,
      scaleSource: { front: front.source, side: side.source },
    },
  };
}
