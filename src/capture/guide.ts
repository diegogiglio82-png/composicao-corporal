import { bodyAxis, LM, moreVisible } from '../measure/levels';
import { a4HorizontalPx } from '../measure/scale';
import { NORMALIZED_HEIGHT } from '../vision/normalize';
import type { Landmarks, Quad, View } from '../measure/types';

export type GuideIssue = 'no_person' | 'not_full_body' | 'a4_missing' | 'too_close' | 'too_far'
  | 'phone_tilted' | 'shoulders_tilted' | 'arms_down' | 'not_profile' | 'not_facing';

export interface FrameState {
  view: View;
  landmarks: Landmarks | null;
  a4: Quad | null;
  frameW: number;
  frameH: number;
  tiltDeg: number | null;
  referenceA4LongPx: number | null;
  travel: boolean;
}

export const ISSUE_TEXT: Record<GuideIssue, string> = {
  no_person: 'Entre no quadro',
  not_full_body: 'Afaste-se até o corpo inteiro aparecer',
  phone_tilted: 'Nivele o celular',
  a4_missing: 'Folha A4 não encontrada: deixe-a inteira à vista, a um palmo do corpo',
  too_close: 'Câmera perto demais: confira a marca do tripé',
  too_far: 'Câmera longe demais: confira a marca do tripé',
  shoulders_tilted: 'Endireite os ombros',
  arms_down: 'Afaste os braços do corpo',
  not_profile: 'Vire de lado para a câmera',
  not_facing: 'Fique de frente para a câmera',
};

const MIN_VISIBILITY = 0.5;
const MAX_PHONE_TILT_DEG = 2;
const MAX_SHOULDER_TILT_DEG = 3;

export function evaluateFrame(s: FrameState): GuideIssue[] {
  const lm = s.landmarks;
  if (!lm) return ['no_person'];
  const issues: GuideIssue[] = [];

  const inFrame = (p: { x: number; y: number }) => p.x >= 0 && p.x <= s.frameW && p.y >= 0 && p.y <= s.frameH;
  // Side: the far side is often hidden, so only the more visible of each pair counts.
  const required = s.view === 'side'
    ? [lm[LM.nose], ...([[LM.shoulderL, LM.shoulderR], [LM.hipL, LM.hipR], [LM.ankleL, LM.ankleR]] as const)
      .map(([l, r]) => moreVisible(lm[l], lm[r]))]
    : [lm[LM.nose], lm[LM.ankleL], lm[LM.ankleR]];
  const fullBody = required.every((p) => p.visibility >= MIN_VISIBILITY && inFrame(p));
  if (!fullBody) issues.push('not_full_body');

  if (s.tiltDeg !== null && s.tiltDeg > MAX_PHONE_TILT_DEG) issues.push('phone_tilted');

  if (!s.a4) {
    issues.push('a4_missing');
  } else if (s.referenceA4LongPx) {
    const tol = s.travel ? 0.15 : 0.03;
    // The reference lives in normalized-photo pixels; convert the live measurement.
    const sizePx = a4HorizontalPx(s.a4) * NORMALIZED_HEIGHT / s.frameH;
    if (sizePx > s.referenceA4LongPx * (1 + tol)) issues.push('too_close');
    else if (sizePx < s.referenceA4LongPx * (1 - tol)) issues.push('too_far');
  }

  const { shoulderY, mouthY, cx } = bodyAxis(lm, s.view === 'side' ? 'side' : 'front');
  const sL = lm[LM.shoulderL];
  const sR = lm[LM.shoulderR];
  const shoulderWidth = Math.abs(sL.x - sR.x);
  const neckSpan = shoulderY - mouthY;
  if (neckSpan <= 0) return [...issues.filter((i) => i !== 'not_full_body'), 'not_full_body'];

  if (s.view === 'side') {
    if (shoulderWidth / neckSpan > 0.6) issues.push('not_profile');
    return issues;
  }

  const tilt = Math.abs(Math.atan2(sR.y - sL.y, sR.x - sL.x) * 180 / Math.PI);
  const tiltFromHorizontal = Math.min(tilt, 180 - tilt);
  if (tiltFromHorizontal > MAX_SHOULDER_TILT_DEG) issues.push('shoulders_tilted');
  if (s.view === 'front') {
    const armsDown = [lm[LM.wristL], lm[LM.wristR]].some((w) => Math.abs(w.x - cx) < 0.6 * shoulderWidth);
    if (armsDown) issues.push('arms_down');
  }
  if (shoulderWidth < 0.5 * neckSpan) issues.push('not_facing');
  return issues;
}

export class ReadyTimer {
  private since: number | null = null;
  constructor(private readonly holdMs = 1500) {}

  update(ready: boolean, nowMs: number): boolean {
    if (!ready) {
      this.since = null;
      return false;
    }
    if (this.since === null) this.since = nowMs;
    return nowMs - this.since >= this.holdMs;
  }
}
