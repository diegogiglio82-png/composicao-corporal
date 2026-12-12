import type { PhotoMeasure } from '../measure/photo';
import type { Mask, Quad } from '../measure/types';
import { fmt } from './dom';

/** Altura máxima do canvas de conferência (economiza memória no celular). */
const MAX_CANVAS_HEIGHT = 1000;
const MASK_RGBA = [0, 170, 255, 90] as const;

const LEVEL_STYLE = [
  { key: 'neckY', cm: 'neckCm', label: 'Pescoço', color: '#ffd400' },
  { key: 'waistY', cm: 'waistCm', label: 'Cintura', color: '#ff3b30' },
  { key: 'hipY', cm: 'hipCm', label: 'Quadril', color: '#34c759' },
] as const;

function drawMask(ctx: CanvasRenderingContext2D, mask: Mask, w: number, h: number): void {
  const layer = new OffscreenCanvas(w, h);
  const lctx = layer.getContext('2d');
  if (!lctx) return;
  const img = lctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const my = Math.min(mask.height - 1, Math.floor(((y + 0.5) * mask.height) / h));
    for (let x = 0; x < w; x++) {
      const mx = Math.min(mask.width - 1, Math.floor(((x + 0.5) * mask.width) / w));
      if (!mask.data[my * mask.width + mx]) continue;
      const p = (y * w + x) * 4;
      img.data[p] = MASK_RGBA[0];
      img.data[p + 1] = MASK_RGBA[1];
      img.data[p + 2] = MASK_RGBA[2];
      img.data[p + 3] = MASK_RGBA[3];
    }
  }
  lctx.putImageData(img, 0, 0);
  ctx.drawImage(layer, 0, 0);
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  ctx.font = 'bold 22px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(x, y - 28, w, 28);
  ctx.fillStyle = color;
  ctx.fillText(text, x + 6, y - 8);
}

/**
 * Desenha a foto reduzida com máscara translúcida, contorno da A4 e linhas dos níveis
 * (rótulos em cm quando medidos). Coordenadas de `measure`, `a4` e `mask` estão em pixels
 * da foto. Devolve a escala canvas/foto.
 */
export function drawOverlay(
  canvas: HTMLCanvasElement, bitmap: ImageBitmap, measure: PhotoMeasure | null,
  a4: Quad | null, mask: Mask | null = null,
): number {
  const scale = Math.min(1, MAX_CANVAS_HEIGHT / bitmap.height);
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return scale;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (mask) drawMask(ctx, mask, canvas.width, canvas.height);

  if (a4) {
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    a4.forEach((p, i) => (i ? ctx.lineTo(p.x * scale, p.y * scale) : ctx.moveTo(p.x * scale, p.y * scale)));
    ctx.closePath();
    ctx.stroke();
  }

  const levels = measure?.levels;
  if (levels && measure) {
    for (const s of LEVEL_STYLE) {
      const y = levels[s.key] * scale;
      const cm = measure[s.cm];
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
      label(ctx, cm === null ? s.label : `${s.label} ${fmt(cm)} cm`, 4, y, s.color);
    }
  }
  return scale;
}

/** Linha horizontal extra (ex.: ombros/quadril no ajuste da cintura), em pixels da foto. */
export function drawGuideLine(canvas: HTMLCanvasElement, scale: number, y: number, text: string, color: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setLineDash([10, 8]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, y * scale);
  ctx.lineTo(canvas.width, y * scale);
  ctx.stroke();
  ctx.setLineDash([]);
  label(ctx, text, canvas.width / 2, y * scale, color);
}

/** Pontos tocados (ajuste manual da A4), em pixels da foto. */
export function drawPoints(canvas: HTMLCanvasElement, scale: number, points: { x: number; y: number }[]): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#ff2d55';
  for (const p of points) {
    ctx.beginPath();
    ctx.arc(p.x * scale, p.y * scale, 8, 0, Math.PI * 2);
    ctx.fill();
  }
}
