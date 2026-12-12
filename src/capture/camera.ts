export interface CameraHandle {
  stop(): void;
  takePhoto(): Promise<Blob>;
}

function waitForMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.videoWidth > 0) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { video.removeEventListener('loadedmetadata', done); resolve(); };
    video.addEventListener('loadedmetadata', done);
  });
}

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
    if (video.videoWidth > video.videoHeight) {
      throw new Error('A câmera entregou a imagem deitada. Segure o celular em pé e tente de novo.');
    }
  } catch (e) {
    stop();
    throw e;
  }

  return {
    stop,
    takePhoto: () => {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return Promise.reject(new Error('Canvas 2D indisponível'));
      ctx.drawImage(video, 0, 0);
      return new Promise((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao capturar a foto'))), 'image/jpeg', 0.95);
      });
    },
  };
}
