import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Landmarks, Mask } from '../measure/types';
import type { RGBAImage } from '../measure/a4';

const MASK_THRESHOLD = 0.5;
const MODELS = `${import.meta.env.BASE_URL}models`;

let heavy: PoseLandmarker | null = null;
let lite: PoseLandmarker | null = null;
let initPromise: Promise<void> | null = null;
let lastTs = -1;

type FilesetLike = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

async function create(
  fileset: FilesetLike,
  model: string,
  runningMode: 'IMAGE' | 'VIDEO',
  outputSegmentationMasks: boolean,
): Promise<PoseLandmarker> {
  const make = (delegate: 'GPU' | 'CPU') =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: `${MODELS}/${model}`, delegate },
      runningMode,
      numPoses: 1,
      outputSegmentationMasks,
    });
  try {
    return await make('GPU');
  } catch (err) {
    console.warn(`PoseLandmarker GPU indisponível (${model}), usando CPU`, err);
    return await make('CPU');
  }
}

async function load(): Promise<void> {
  let h: PoseLandmarker | null = null;
  try {
    const fileset = await FilesetResolver.forVisionTasks(`${MODELS}/wasm`);
    h = await create(fileset, 'pose_landmarker_heavy.task', 'IMAGE', true);
    const l = await create(fileset, 'pose_landmarker_lite.task', 'VIDEO', false);
    heavy = h;
    lite = l;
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
  const result = heavy.detect(bitmap);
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

export function analyzeVideoFrame(video: HTMLVideoElement, tsMs: number): Landmarks | null {
  if (!lite) throw new Error('initVision() não foi chamado');
  if (video.videoWidth === 0) return null;
  const ts = Math.max(tsMs, lastTs + 1);
  lastTs = ts;
  const result = lite.detectForVideo(video, ts);
  const raw = result.landmarks[0];
  return raw ? toPixels(raw, video.videoWidth, video.videoHeight) : null;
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
