import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Landmarks, Mask } from '../measure/types';
import type { RGBAImage } from '../measure/a4';

const MASK_THRESHOLD = 0.5;
const MODELS = `${import.meta.env.BASE_URL}models`;

let heavy: PoseLandmarker | null = null;
let heavyDelegate: 'GPU' | 'CPU' = 'GPU';
let heavyCpu: Promise<PoseLandmarker> | null = null;
let lite: PoseLandmarker | null = null;
let initPromise: Promise<void> | null = null;
let lastTs = -1;

type FilesetLike = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

async function create(
  fileset: FilesetLike,
  model: string,
  runningMode: 'IMAGE' | 'VIDEO',
  outputSegmentationMasks: boolean,
): Promise<{ lm: PoseLandmarker; delegate: 'GPU' | 'CPU' }> {
  const make = (delegate: 'GPU' | 'CPU') =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: `${MODELS}/${model}`, delegate },
      runningMode,
      numPoses: 1,
      outputSegmentationMasks,
    });
  try {
    return { lm: await make('GPU'), delegate: 'GPU' };
  } catch (err) {
    console.warn(`PoseLandmarker GPU indisponível (${model}), usando CPU`, err);
    return { lm: await make('CPU'), delegate: 'CPU' };
  }
}

async function load(): Promise<void> {
  let h: PoseLandmarker | null = null;
  try {
    const fileset = await FilesetResolver.forVisionTasks(`${MODELS}/wasm`);
    const created = await create(fileset, 'pose_landmarker_heavy.task', 'IMAGE', true);
    h = created.lm;
    const l = await create(fileset, 'pose_landmarker_lite.task', 'VIDEO', false);
    heavy = h;
    heavyDelegate = created.delegate;
    lite = l.lm;
  } catch (err) {
    h?.close();
    throw err;
  }
}

export function initVision(): Promise<void> {
  if (!initPromise) {
    initPromise = load().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

function toPixels(
  raw: { x: number; y: number; visibility?: number }[],
  width: number,
  height: number,
): Landmarks {
  return raw.map((l) => ({ x: l.x * width, y: l.y * height, visibility: l.visibility ?? 0 }));
}

function resampleMask(m: Mask, width: number, height: number): Mask {
  if (m.width === width && m.height === height) return m;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(m.height - 1, Math.floor(((y + 0.5) * m.height) / height));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(m.width - 1, Math.floor(((x + 0.5) * m.width) / width));
      data[y * width + x] = m.data[sy * m.width + sx];
    }
  }
  return { width, height, data };
}

/** Detecta pose e máscara (mesmas dimensões do bitmap). Não fecha o bitmap: o chamador é dono dele. */
export function analyzeImage(bitmap: ImageBitmap): { landmarks: Landmarks; mask: Mask } | null {
  if (!heavy) throw new Error('initVision() não foi chamado');
  return analyzeWith(heavy, bitmap);
}

/**
 * Como `analyzeImage`, mas se o detector na GPU não achar ninguém, tenta de novo na CPU
 * (criada só na primeira vez): em alguns celulares a GPU devolve resultado vazio.
 */
export async function analyzeImageRobust(bitmap: ImageBitmap): Promise<{ landmarks: Landmarks; mask: Mask } | null> {
  const first = analyzeImage(bitmap);
  if (first || heavyDelegate === 'CPU') return first;
  if (!heavyCpu) {
    heavyCpu = FilesetResolver.forVisionTasks(`${MODELS}/wasm`).then((fs) => PoseLandmarker.createFromOptions(fs, {
      baseOptions: { modelAssetPath: `${MODELS}/pose_landmarker_heavy.task`, delegate: 'CPU' },
      runningMode: 'IMAGE', numPoses: 1, outputSegmentationMasks: true,
    }));
    heavyCpu.catch(() => { heavyCpu = null; });
  }
  return analyzeWith(await heavyCpu, bitmap);
}

function analyzeWith(lm: PoseLandmarker, bitmap: ImageBitmap): { landmarks: Landmarks; mask: Mask } | null {
  const result = lm.detect(bitmap);
  try {
    const raw = result.landmarks[0];
    const segmentation = result.segmentationMasks?.[0];
    if (!raw || !segmentation) return null;
    const floats = segmentation.getAsFloat32Array();
    const data = new Uint8Array(floats.length);
    for (let i = 0; i < floats.length; i++) data[i] = floats[i] > MASK_THRESHOLD ? 1 : 0;
    const mask = resampleMask(
      { width: segmentation.width, height: segmentation.height, data },
      bitmap.width,
      bitmap.height,
    );
    return { landmarks: toPixels(raw, bitmap.width, bitmap.height), mask };
  } finally {
    result.segmentationMasks?.forEach((m) => m.close());
  }
}

let liteStill: Promise<PoseLandmarker> | null = null;

/** Fecha o detector de busca de rotação (recriado se for preciso de novo). */
export async function closeStillFrame(): Promise<void> {
  const p = liteStill;
  liteStill = null;
  (await p?.catch(() => null))?.close();
}

/**
 * Pose num quadro isolado (detector leve em modo imagem, sem acompanhar quadros anteriores).
 * Usado para descobrir a rotação da câmera: alternar rotações no modo vídeo confunde o rastreio.
 */
export async function analyzeStillFrame(
  source: HTMLCanvasElement | OffscreenCanvas, width: number, height: number,
): Promise<Landmarks | null> {
  if (!liteStill) {
    liteStill = FilesetResolver.forVisionTasks(`${MODELS}/wasm`).then((fs) => create(fs, 'pose_landmarker_lite.task', 'IMAGE', false))
      .then((c) => c.lm);
    liteStill.catch(() => { liteStill = null; });
  }
  const lm = await liteStill;
  const raw = lm.detect(source).landmarks[0];
  return raw ? toPixels(raw, width, height) : null;
}

/**
 * Pose num quadro ao vivo (detector leve, modo vídeo). `source` pode ser o vídeo ou um canvas
 * com o quadro já girado; `width`/`height` são as dimensões dele (pontos devolvidos em pixels).
 */
export function analyzeVideoFrame(
  source: HTMLVideoElement | HTMLCanvasElement | OffscreenCanvas, width: number, height: number, tsMs: number,
): Landmarks | null {
  if (!lite) throw new Error('initVision() não foi chamado');
  if (width === 0 || height === 0) return null;
  const ts = Math.max(tsMs, lastTs + 1);
  lastTs = ts;
  const result = lite.detectForVideo(source, ts);
  const raw = result.landmarks[0];
  return raw ? toPixels(raw, width, height) : null;
}

export interface PoseProbe {
  delegate: 'GPU' | 'CPU';
  ok: boolean;
  error?: string;
  ms?: number;
  landmarks?: number;
  visibility?: number[];
  maskSize?: string;
  maskCoverage?: number;
}

const probes = new Map<'GPU' | 'CPU', Promise<PoseLandmarker>>();

/** Fecha os detectores criados por `probePose` (chamar ao sair da tela de diagnóstico). */
export async function closeProbes(): Promise<void> {
  const all = [...probes.values()];
  probes.clear();
  for (const p of all) (await p.catch(() => null))?.close();
}

/**
 * Só para a tela de diagnóstico: roda a imagem num detector com o delegate pedido (sem
 * fallback; criado uma vez e reaproveitado até `closeProbes`) e descreve o resultado.
 * Não fecha o bitmap.
 */
export async function probePose(bitmap: ImageBitmap, delegate: 'GPU' | 'CPU'): Promise<PoseProbe> {
  try {
    let pending = probes.get(delegate);
    if (!pending) {
      pending = FilesetResolver.forVisionTasks(`${MODELS}/wasm`).then((fs) => PoseLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: `${MODELS}/pose_landmarker_heavy.task`, delegate },
        runningMode: 'IMAGE', numPoses: 1, outputSegmentationMasks: true,
      }));
      probes.set(delegate, pending);
      pending.catch(() => probes.delete(delegate));
    }
    const lm = await pending;
    const t0 = performance.now();
    const r = lm.detect(bitmap);
    const ms = Math.round(performance.now() - t0);
    const raw = r.landmarks[0];
    const seg = r.segmentationMasks?.[0];
    let maskCoverage: number | undefined;
    let maskSize: string | undefined;
    if (seg) {
      const f = seg.getAsFloat32Array();
      let n = 0;
      for (let i = 0; i < f.length; i++) if (f[i] > MASK_THRESHOLD) n++;
      maskCoverage = +(n / f.length).toFixed(3);
      maskSize = `${seg.width}x${seg.height}`;
    }
    r.segmentationMasks?.forEach((m) => m.close());
    return {
      delegate, ok: true, ms, landmarks: raw?.length ?? 0,
      visibility: raw ? [0, 11, 12, 23, 24, 27, 28].map((k) => +(raw[k].visibility ?? 0).toFixed(2)) : undefined,
      maskSize, maskCoverage,
    };
  } catch (err) {
    return { delegate, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Aloca um buffer RGBA completo da imagem: chamar uma vez por foto. Não fecha o bitmap. */
export function toRGBAImage(bitmap: ImageBitmap): RGBAImage {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');
  ctx.drawImage(bitmap, 0, 0);
  const { width, height, data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width, height, data };
}
