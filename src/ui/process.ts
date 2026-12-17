import { readExif } from '../importer/exif';
import { detectA4 } from '../measure/a4';
import { measurePhoto, type PhotoContext, type PhotoMeasure } from '../measure/photo';
import { measureSession } from '../measure/session';
import type { Landmarks, Mask, View } from '../measure/types';
import {
  deletePhotoBlob, getPhotoBlob, listSessions, savePhotoBlob, saveSession, saveSettings,
  type Session, type Settings, type StoredPhoto,
} from '../store/db';
import { normalizePhoto } from '../vision/normalize';
import { analyzeImageRobust, initVision, toRGBAImage } from '../vision/vision';
import { errorText } from './dom';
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

/** Medida inválida (como 'no_person') de uma foto cuja análise ou medição lançou erro. */
function failedMeasure(photo: StoredPhoto, err: unknown): PhotoMeasure {
  return noPersonMeasure(photo.id, photo.view as 'front' | 'side', `Falha ao analisar a foto: ${errorText(err)}`);
}

/** Erro de análise de uma foto específica (o modelo rodou, mas falhou nesta imagem). */
class PhotoAnalysisError extends Error {}

/**
 * Analisa (pelo cache) e mede. Erros desta foto (análise ou medição) viram uma medida
 * inválida com o motivo; falhas gerais (modelo que não carrega, foto ausente no
 * armazenamento) propagam, para o chamador não trocar medidas válidas por falhas.
 */
async function measureSafely(photo: StoredPhoto, settings: Settings, session: Session): Promise<PhotoMeasure> {
  let analysis: Analysis | null;
  try {
    analysis = await getAnalysis(photo.id);
  } catch (err) {
    if (err instanceof PhotoAnalysisError) return failedMeasure(photo, err.cause ?? err);
    throw err;
  }
  try {
    return measureOne(photo, analysis, settings, session);
  } catch (err) {
    return failedMeasure(photo, err);
  }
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
    const photo: StoredPhoto = {
      id, sessionId: session.id, view: input.view, source: input.source,
      phoneTiltDeg: input.phoneTiltDeg, exif, a4: null, a4Manual: false,
    };
    await savePhotoBlob(id, norm.blob);
    session.photos.push(photo);
    if (input.view === 'back') return;
    let measure: PhotoMeasure;
    try {
      const analysis = await analyzeImageRobust(norm.bitmap);
      analyses.set(id, analysis);
      if (analysis) photo.a4 = detectA4(toRGBAImage(norm.bitmap), analysis.mask);
      measure = measureOne(photo, analysis, settings, session);
    } catch (err) {
      // A foto fica guardada e aparece como descartada, com o motivo.
      measure = failedMeasure(photo, err);
    }
    session.measures.push(measure);
  } finally {
    norm.bitmap.close();
  }
}

/**
 * Tira as fotos (e medidas) de uma vista da sessão em memória; a sessão volta a ser rascunho.
 * Devolve os ids removidos: apague os blobs com `discardPhotos` só depois de salvar a sessão.
 */
export function clearView(session: Session, view: View): string[] {
  const ids = session.photos.filter((p) => p.view === view).map((p) => p.id);
  const gone = new Set(ids);
  session.photos = session.photos.filter((p) => !gone.has(p.id));
  session.measures = session.measures.filter((m) => !gone.has(m.photoId));
  session.result = null;
  session.failureReason = null;
  return ids;
}

/** Apaga blobs (e análises em cache) de fotos que a sessão salva já não referencia. */
export async function discardPhotos(ids: string[]): Promise<void> {
  for (const id of ids) {
    analyses.delete(id);
    await deletePhotoBlob(id);
  }
}

/**
 * Substitui as fotos de uma vista: limpa a vista, acrescenta cada arquivo e salva a sessão
 * mesmo se algum falhar (as fotos já guardadas continuam referenciadas). Os blobs antigos
 * só são apagados depois que a sessão foi salva.
 */
export async function replaceView(
  session: Session, settings: Settings, view: View,
  files: { file: Blob; phoneTiltDeg: number | null }[], source: 'capture' | 'import',
  onProgress?: (i: number, n: number) => void,
): Promise<void> {
  const removed = clearView(session, view);
  try {
    for (const [i, f] of files.entries()) {
      onProgress?.(i, files.length);
      await addPhoto(session, settings, { view, file: f.file, source, phoneTiltDeg: f.phoneTiltDeg });
    }
  } finally {
    await saveSession(session);
    await saveSettings(settings);
    await discardPhotos(removed);
  }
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
    let a: Analysis | null;
    try {
      a = await analyzeImageRobust(bitmap);
    } catch (err) {
      throw new PhotoAnalysisError(errorText(err), { cause: err });
    }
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
  const m = await measureSafely(photo, settings, session);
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
    measures.push(await measureSafely(p, settings, session));
  }
  session.measures = measures;
}

/** Combina as fotos em `result` (ou `failureReason`), usando as 3 sessões válidas mais recentes. */
export async function finalizeSession(session: Session, settings: Settings): Promise<void> {
  const previous = previousResults(await listSessions(), session);
  try {
    const outcome = measureSession(session.measures, photoContext(settings, session), previous);
    session.result = outcome.ok ? outcome.result : null;
    session.failureReason = outcome.ok ? null : outcome.reason;
  } catch (err) {
    session.result = null;
    session.failureReason = err instanceof Error ? err.message : String(err);
  }
}
