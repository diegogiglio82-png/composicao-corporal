export interface CameraHandle {
  stop(): void;
  takePhoto(): Promise<Blob>;
}

export async function startCamera(video: HTMLVideoElement): Promise<CameraHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment', width: { ideal: 3000 }, height: { ideal: 4000 } },
    audio: false,
  });
  video.srcObject = stream;
  video.playsInline = true;
  video.muted = true;
  await video.play();
  const track = stream.getVideoTracks()[0];

  const canvasPhoto = (): Promise<Blob> => {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    return new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao capturar a foto'))), 'image/jpeg', 0.95);
    });
  };

  return {
    stop: () => {
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    },
    takePhoto: async () => {
      const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto(): Promise<Blob> } }).ImageCapture;
      if (IC) {
        try { return await new IC(track).takePhoto(); } catch { /* fall back to canvas */ }
      }
      return canvasPhoto();
    },
  };
}
