import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Landmarks, Mask } from '../measure/types';
import type { RGBAImage } from '../measure/a4';

const MASK_THRESHOLD = 0.5;
const MODELS = `${import.meta.env.BASE_URL}models`;

let heavy: PoseLandmarker | null = null;
let lite: PoseLandmarker | null = null;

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
  } catch {
    return await make('CPU');
  }
}

export async function initVision(): Promise<void> {
  if (heavy && lite) return;
  const fileset = await FilesetResolver.forVisionTasks(`${MODELS}/wasm`);
  heavy = await create(fileset, 'pose_landmarker_heavy.task', 'IMAGE', true);
  lite = await create(fileset, 'pose_landmarker_lite.task', 'VIDEO', false);
}

function toPixels(
  raw: { x: number; y: number; visibility?: number }[],
  width: number,
  height: number,
): Landmarks {
  return raw.map((l) => ({ x: l.x * width, y: l.y * height, visibility: l.visibility ?? 0 }));
}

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
    return {
      landmarks: toPixels(raw, bitmap.width, bitmap.height),
      mask: { width: segmentation.width, height: segmentation.height, data },
    };
  } finally {
    result.segmentationMasks?.forEach((m) => m.close());
  }
}

export function analyzeVideoFrame(video: HTMLVideoElement, tsMs: number): Landmarks | null {
  if (!lite) throw new Error('initVision() não foi chamado');
  const result = lite.detectForVideo(video, tsMs);
  const raw = result.landmarks[0];
  return raw ? toPixels(raw, video.videoWidth, video.videoHeight) : null;
}

export function toRGBAImage(bitmap: ImageBitmap): RGBAImage {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');
  ctx.drawImage(bitmap, 0, 0);
  const { width, height, data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width, height, data };
}
