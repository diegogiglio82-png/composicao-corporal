import { readExif } from '../importer/exif';
import { detectA4 } from '../measure/a4';
import { measurePhoto, type PhotoContext, type PhotoMeasure } from '../measure/photo';
import { measureSession } from '../measure/session';
import type { Landmarks, Mask, View } from '../measure/types';
import {
  getPhotoBlob, listSessions, savePhotoBlob,
  type Session, type Settings, type StoredPhoto,
} from '../store/db';
import { normalizePhoto } from '../vision/normalize';
import { analyzeImage, initVision, toRGBAImage } from '../vision/vision';
import { noPersonMeasure, previousResults, withExifFlag } from './logic';

export interface Analysis { landmarks: Landmarks; mask: Mask }

/** Análise (pose + máscara) por foto, em memória: evita rodar o modelo de novo ao remedir. */
const analyses = new Map<string, Analysis | null>();

export function photoContext(settings: Settings, session: Session): PhotoContext {
  return {
    sex: settings.sex, heightCm: settings.heightCm, setup: settings.setup,
    waistRatio: settings.waistRatio, referenceA4LongPx: settings.referenceA4LongPx,
    travel: session.kind === 'travel',
  };
}

function measureOne(photo: StoredPhoto, analysis: Analysis | null, settings: Settings, session: Session): PhotoMeasure {
  const view = photo.view as 'front' | 'side';
  const m = analysis
    ? measurePhoto(
      { photoId: photo.id, view, mask: analysis.mask, landmarks: analysis.landmarks, a4: photo.a4, phoneTiltDeg: photo.phoneTiltDeg },
      photoContext(settings, session),
    )
    : noPersonMeasure(photo.id, view);
  return withExifFlag(m, settings.referenceExif, photo.exif);
}

/**
 * Normaliza, guarda e mede uma foto, acrescentando-a à sessão (mutável; o chamador salva
 * sessão e settings). Fotos de costas são guardadas mas não medidas. Na primeira importação
 * define `settings.referenceExif`.
 */
export async function addPhoto(
  session: Session, settings: Settings,
  input: { view: View; file: Blob; source: 'capture' | 'import'; phoneTiltDeg: number | null },
): Promise<void> {
  const id = crypto.randomUUID();
  const exif = input.source === 'import' ? await readExif(input.file) : null;
  if (exif && settings.referenceExif === null) settings.referenceExif = exif;
  if (input.view !== 'back') await initVision();
  const norm = await normalizePhoto(input.file);
  try {
    await savePhotoBlob(id, norm.blob);
    const photo: StoredPhoto = {
      id, sessionId: session.id, view: input.view, source: input.source,
      phoneTiltDeg: input.phoneTiltDeg, exif, a4: null, a4Manual: false,
    };
    session.photos.push(photo);
    if (input.view === 'back') return;
    const analysis = analyzeImage(norm.bitmap);
    analyses.set(id, analysis);
    if (analysis) photo.a4 = detectA4(toRGBAImage(norm.bitmap), analysis.mask);
    session.measures.push(measureOne(photo, analysis, settings, session));
  } finally {
    norm.bitmap.close();
  }
}

/** Remove as fotos (e medidas) de uma vista da sessão; a sessão volta a ser rascunho. */
export function clearView(session: Session, view: View): void {
  const ids = new Set(session.photos.filter((p) => p.view === view).map((p) => p.id));
  session.photos = session.photos.filter((p) => !ids.has(p.id));
  session.measures = session.measures.filter((m) => !ids.has(m.photoId));
  ids.forEach((id) => analyses.delete(id));
  session.result = null;
  session.failureReason = null;
}

export async function loadBitmap(photoId: string): Promise<ImageBitmap> {
  const blob = await getPhotoBlob(photoId);
  if (!blob) throw new Error('Foto não encontrada no armazenamento');
  return createImageBitmap(blob);
}

/** Pose + máscara da foto normalizada guardada (do cache ou rodando o modelo de novo). */
export async function getAnalysis(photoId: string): Promise<Analysis | null> {
  if (analyses.has(photoId)) return analyses.get(photoId) ?? null;
  await initVision();
  const bitmap = await loadBitmap(photoId);
  try {
    const a = analyzeImage(bitmap);
    analyses.set(photoId, a);
    return a;
  } finally {
    bitmap.close();
  }
}

/** Remede uma foto (ex.: depois de marcar a A4 à mão). */
export async function remeasurePhoto(session: Session, settings: Settings, photoId: string): Promise<void> {
  const photo = session.photos.find((p) => p.id === photoId);
  if (!photo || photo.view === 'back') return;
  const m = measureOne(photo, await getAnalysis(photoId), settings, session);
  const i = session.measures.findIndex((x) => x.photoId === photoId);
  if (i >= 0) session.measures[i] = m;
  else session.measures.push(m);
}

/** Remede todas as fotos de frente/perfil (ex.: depois de mudar a proporção da cintura). */
export async function remeasureAll(
  session: Session, settings: Settings, onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const photos = session.photos.filter((p) => p.view !== 'back');
  const measures: PhotoMeasure[] = [];
  for (const [i, p] of photos.entries()) {
    onProgress?.(i, photos.length);
    measures.push(measureOne(p, await getAnalysis(p.id), settings, session));
  }
  session.measures = measures;
}

/** Combina as fotos em `result` (ou `failureReason`), usando as 3 sessões válidas mais recentes. */
export async function finalizeSession(session: Session, settings: Settings): Promise<void> {
  const previous = previousResults(await listSessions(), session.id);
  try {
    const outcome = measureSession(session.measures, photoContext(settings, session), previous);
    session.result = outcome.ok ? outcome.result : null;
    session.failureReason = outcome.ok ? null : outcome.reason;
  } catch (err) {
    session.result = null;
    session.failureReason = err instanceof Error ? err.message : String(err);
  }
}
