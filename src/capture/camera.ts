import { rotatedSize, type Rotation } from './rotation';

export interface CameraHandle {
  stop(): void;
  /** Foto em resolução cheia, já girada pela rotação dada. */
  takePhoto(rot: Rotation): Promise<Blob>;
  /** Desenha o quadro atual girado em `canvas`, com altura `height` (largura proporcional). */
  drawFrame(canvas: HTMLCanvasElement | OffscreenCanvas, rot: Rotation, height: number): void;
  readonly width: number;
  readonly height: number;
}

function waitForMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.videoWidth > 0) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { video.removeEventListener('loadedmetadata', done); resolve(); };
    video.addEventListener('loadedmetadata', done);
  });
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Desenha o vídeo girado `rot` graus (horário) ocupando o canvas inteiro. */
function drawRotated(ctx: Ctx2D, video: HTMLVideoElement, rot: Rotation, outW: number, outH: number): void {
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rot * Math.PI) / 180);
  // Depois de girar 90°/270°, a largura do desenho corresponde à altura de saída.
  const w = rot === 0 ? outW : outH;
  const h = rot === 0 ? outH : outW;
  ctx.drawImage(video, -w / 2, -h / 2, w, h);
  ctx.restore();
}

/**
 * Abre a câmera traseira. Alguns celulares entregam o vídeo deitado mesmo com o aparelho em
 * pé (o Chrome não gira os quadros): quem usa decide a rotação (ver `RotationLock`).
 */
export async function startCamera(video: HTMLVideoElement): Promise<CameraHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment', width: { ideal: 2160 }, height: { ideal: 3840 } },
    audio: false,
  });
  const stop = () => {
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  try {
    video.srcObject = stream;
    video.playsInline = true;
    video.muted = true;
    await video.play();
    await waitForMetadata(video);
  } catch (e) {
    stop();
    throw e;
  }

  return {
    stop,
    get width() { return video.videoWidth; },
    get height() { return video.videoHeight; },
    drawFrame: (canvas, rot, height) => {
      const size = rotatedSize(video.videoWidth, video.videoHeight, rot);
      const width = Math.max(1, Math.round((size.width * height) / size.height));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext('2d') as Ctx2D | null;
      if (ctx) drawRotated(ctx, video, rot, width, height);
    },
    takePhoto: (rot) => {
      const size = rotatedSize(video.videoWidth, video.videoHeight, rot);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return Promise.reject(new Error('Canvas 2D indisponível'));
      drawRotated(ctx, video, rot, size.width, size.height);
      return new Promise((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao capturar a foto'))), 'image/jpeg', 0.95);
      });
    },
  };
}
