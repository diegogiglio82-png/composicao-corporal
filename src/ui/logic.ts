import { exifChanged } from '../importer/exif';
import { median } from '../measure/mask';
import type { PhotoMeasure } from '../measure/photo';
import { quadSidesPx } from '../measure/scale';
import { scaleSourceOf, type SessionResult } from '../measure/session';
import type { Point, QcFlag, Quad } from '../measure/types';
import type { ExifInfo, Session, Settings } from '../store/db';
import { fmt } from './dom';

/** Meta de repetibilidade: variação do % bruto entre sessões de teste do mesmo dia. */
export const TEST_VARIATION_GOAL = 0.7;
const PREVIOUS_WINDOW = 3;

export const FLAG_TEXT: Record<QcFlag, string> = {
  no_person: 'Corpo não encontrado',
  a4_missing: 'Folha A4 não encontrada (escala pela altura)',
  a4_size: 'Tamanho da A4 diferente da referência: confira a distância',
  height: 'Altura estimada diferente da configurada',
  tilt_pose: 'Ombros ou quadril inclinados',
  arms_touching: 'Braços encostados no corpo',
  side_rotated: 'Perfil girado: fique de lado para a câmera',
  phone_tilt: 'Celular fora do nível',
  mask_irregular: 'Contorno irregular no nível de medida',
  exif_changed: 'Configuração da câmera mudou (EXIF)',
};

export const FAILURE_TEXT: Record<string, string> = {
  no_valid_front: 'Nenhuma foto de frente válida',
  no_valid_side: 'Nenhuma foto de perfil válida',
};

export const failureText = (reason: string): string => FAILURE_TEXT[reason] ?? reason;

const pad = (n: number) => String(n).padStart(2, '0');

/** Data local no formato YYYY-MM-DD. */
export function todayLocal(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Ordena 4 cantos tocados em qualquer ordem como [TL, TR, BR, BL] (coordenadas de tela, y para baixo). */
export function sortQuad(points: Point[]): Quad {
  if (points.length !== 4) throw new Error('sortQuad precisa de 4 pontos');
  const cx = points.reduce((s, p) => s + p.x, 0) / 4;
  const cy = points.reduce((s, p) => s + p.y, 0) / 4;
  const byAngle = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let start = 0;
  byAngle.forEach((p, i) => { if (p.x + p.y < byAngle[start].x + byAngle[start].y) start = i; });
  const q = [0, 1, 2, 3].map((i) => byAngle[(start + i) % 4]);
  return [q[0], q[1], q[2], q[3]];
}

/** Proporção da cintura entre a linha dos ombros e a do quadril, limitada a [0, 1]. */
export function waistRatioFromY(y: number, shoulderY: number, hipY: number): number {
  const r = (y - shoulderY) / (hipY - shoulderY);
  return Math.min(1, Math.max(0, r));
}

const newestFirst = (a: Session, b: Session) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);

/** Sessão cujo resultado usou a escala pela altura em alguma vista (sessões antigas sem o campo contam como A4). */
const heightScaled = (r: SessionResult): boolean =>
  r.scaleSource?.front === 'height' || r.scaleSource?.side === 'height';

/**
 * Resultados das (até) 3 sessões mais recentes com resultado e data até a da atual, exceto a
 * própria, as de teste e as com escala pela altura; mais recente primeiro (base da checagem de deriva).
 */
export function previousResults(sessions: Session[], current: Session): SessionResult[] {
  return sessions
    .filter((s) => s.id !== current.id && s.kind !== 'test' && s.result !== null && s.date <= current.date)
    .filter((s) => !heightScaled(s.result as SessionResult))
    .sort(newestFirst)
    .slice(0, PREVIOUS_WINDOW)
    .map((s) => s.result as SessionResult);
}

export interface TestVariation { date: string; count: number; variation: number; ok: boolean }

/** Por dia, máx − mín do % bruto das sessões 'test' com resultado (só dias com ≥ 2). Mais recente primeiro. */
export function testVariations(sessions: Session[]): TestVariation[] {
  const byDate = new Map<string, number[]>();
  for (const s of sessions) {
    if (s.kind !== 'test' || !s.result) continue;
    const list = byDate.get(s.date) ?? [];
    list.push(s.result.bodyFatRaw);
    byDate.set(s.date, list);
  }
  return [...byDate.entries()]
    .filter(([, v]) => v.length >= 2)
    .map(([date, v]) => {
      const variation = Math.max(...v) - Math.min(...v);
      return { date, count: v.length, variation, ok: variation <= TEST_VARIATION_GOAL + 1e-9 };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Mediana do lado maior da A4 (px da foto normalizada) nas fotos de frente válidas com A4. */
export function referenceA4FromSession(session: Session): number | null {
  const valid = new Set(session.measures.filter((m) => m.view === 'front' && m.valid).map((m) => m.photoId));
  const sides = session.photos
    .filter((p) => p.view === 'front' && p.a4 && valid.has(p.id))
    .map((p) => quadSidesPx(p.a4 as Quad).longPx);
  return sides.length > 0 ? median(sides) : null;
}

/** Medida de foto em que o modelo não encontrou pessoa (ou falhou: `reason` diz por quê). */
export function noPersonMeasure(photoId: string, view: 'front' | 'side', reason?: string): PhotoMeasure {
  return {
    photoId, view, levels: null, cmPerPx: null,
    neckCm: null, waistCm: null, hipCm: null, flags: ['no_person'], valid: false,
    scaleSource: 'height', a4LongPx: null, a4ShortPx: null, estimatedHeightCm: null,
    ...(reason !== undefined ? { reason } : {}),
  };
}

/** Acrescenta o aviso 'exif_changed' (não invalida a foto). */
export function withExifFlag(m: PhotoMeasure, ref: ExifInfo | null, cur: ExifInfo | null): PhotoMeasure {
  if (!ref || !cur || !exifChanged(ref, cur) || m.flags.includes('exif_changed')) return m;
  return { ...m, flags: [...m.flags, 'exif_changed'] };
}

export function sessionHasAlerts(s: Session): boolean {
  return (s.result?.sessionFlags.length ?? 0) > 0 || s.measures.some((m) => m.flags.length > 0);
}

/** Mudar o tipo da sessão só afeta as medidas quando entra ou sai de 'travel' (tolerância da A4). */
export function kindChangeNeedsRemeasure(from: Session['kind'], to: Session['kind'], hasMeasures: boolean): boolean {
  return hasMeasures && (from === 'travel') !== (to === 'travel');
}

/** Configuração sem a referência da A4 nem a da câmera (EXIF): a próxima sessão aceita as redefine. */
export function clearReferences(s: Settings): Settings {
  return { ...s, referenceA4LongPx: null, referenceExif: null };
}

/**
 * Ao salvar a configuração: se a distância câmera–parede ou calcanhares–parede mudou, a A4
 * de referência (e a câmera) deixam de valer e são apagadas.
 */
export function withReferencesForSetup(prev: Settings | null, next: Settings): Settings {
  if (!prev) return next;
  const moved = prev.setup.cameraToWallCm !== next.setup.cameraToWallCm
    || prev.setup.heelsToWallCm !== next.setup.heelsToWallCm;
  return moved ? clearReferences(next) : next;
}

/** Aviso de versão nova: só quando há uma, fora da captura e sem processamento em andamento. */
export function shouldShowUpdateBanner(needRefresh: boolean, hash: string, busy: boolean): boolean {
  return needRefresh && !busy && !hash.startsWith('#/capture');
}

/** Linha de diagnóstico da foto: altura estimada, origem da escala e lados da A4 (px da foto normalizada). */
export function photoDiagnostics(m: PhotoMeasure): string {
  const height = m.estimatedHeightCm != null ? `${fmt(m.estimatedHeightCm)} cm` : '—';
  const scale = scaleSourceOf(m) === 'a4' ? 'A4' : 'altura';
  const a4 = m.a4LongPx != null && m.a4ShortPx != null ? `${fmt(m.a4LongPx)} × ${fmt(m.a4ShortPx)} px` : '—';
  return `Altura estimada ${height} · escala: ${scale} · A4 ${a4}`;
}

/** Sessão já medida (com resultado ou motivo de falha); senão é rascunho. */
export const isProcessed = (s: Session): boolean => s.result !== null || s.failureReason !== null;
