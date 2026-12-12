import { bodyAxis } from '../measure/levels';
import type { PhotoMeasure } from '../measure/photo';
import type { Point, Quad } from '../measure/types';
import { h } from './dom';
import { sortQuad, waistRatioFromY } from './logic';
import { drawGuideLine, drawOverlay, drawPoints } from './overlay';
import type { Analysis } from './process';

/**
 * Painel de confirmação da cintura (homens, uma vez): o slider move a linha da cintura entre
 * a linha dos ombros e a do quadril; `onConfirm` recebe a nova proporção.
 */
export function waistPanel(
  bitmap: ImageBitmap, measure: PhotoMeasure, analysis: Analysis,
  onConfirm: (waistRatio: number) => void,
): HTMLElement {
  const { shoulderY, hipY } = bodyAxis(analysis.landmarks);
  const canvas = h('canvas', { class: 'photo' });
  const slider = h('input', {
    type: 'range', min: String(Math.round(shoulderY)), max: String(Math.round(hipY)), step: '1',
    value: String(Math.round(measure.levels?.waistY ?? (shoulderY + hipY) / 2)),
    'aria-label': 'Altura da linha da cintura',
  });
  const draw = () => {
    const y = Number(slider.value);
    const levels = measure.levels ? { ...measure.levels, waistY: y } : null;
    const scale = drawOverlay(canvas, bitmap, { ...measure, levels, waistCm: null }, null, analysis.mask);
    drawGuideLine(canvas, scale, shoulderY, 'ombros', '#ffffff');
    drawGuideLine(canvas, scale, hipY, 'quadril', '#ffffff');
  };
  slider.addEventListener('input', draw);
  draw();
  return h('section', { class: 'card highlight' },
    h('h2', null, 'Confirme a altura da cintura'),
    h('p', null, 'Mova a linha vermelha até o umbigo. Isso é feito só uma vez e vale para todas as sessões.'),
    canvas,
    slider,
    h('button', {
      type: 'button', class: 'primary',
      onclick: () => onConfirm(waistRatioFromY(Number(slider.value), shoulderY, hipY)),
    }, 'Confirmar cintura no umbigo'),
  );
}

/** Tela cheia para marcar à mão os 4 cantos da A4 (em qualquer ordem). */
export function a4Editor(bitmap: ImageBitmap, onSave: (quad: Quad) => void, onCancel: () => void): HTMLElement {
  const canvas = h('canvas', { class: 'photo tap' });
  const status = h('p', { class: 'editor-status' });
  let points: Point[] = [];
  let scale = 1;
  const draw = () => {
    scale = drawOverlay(canvas, bitmap, null, null);
    drawPoints(canvas, scale, points);
    status.textContent = `Toque nos 4 cantos da folha A4 (${points.length} de 4). Use o zoom com dois dedos se precisar.`;
  };
  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) * canvas.width) / rect.width / scale;
    const y = ((e.clientY - rect.top) * canvas.height) / rect.height / scale;
    points.push({ x, y });
    draw();
    if (points.length === 4) onSave(sortQuad(points));
  });
  draw();
  return h('div', { class: 'editor' },
    status,
    canvas,
    h('div', { class: 'row-buttons' },
      h('button', { type: 'button', onclick: () => { points = []; draw(); } }, 'Recomeçar'),
      h('button', { type: 'button', onclick: onCancel }, 'Cancelar'),
    ),
  );
}
