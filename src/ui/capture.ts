import type { CameraHandle } from '../capture/camera';
import { startCamera } from '../capture/camera';
import { isUprightPerson, RotationLock } from '../capture/rotation';
import { evaluateFrame, ISSUE_TEXT, ReadyTimer, type GuideIssue } from '../capture/guide';
import { watchTilt } from '../capture/orientation';
import { beep, say } from '../capture/voice';
import { detectA4 } from '../measure/a4';
import type { Landmarks, Mask, Quad, View } from '../measure/types';
import { getSession, getSettings } from '../store/db';
import { analyzeStillFrame, analyzeVideoFrame, closeStillFrame, initVision } from '../vision/vision';
import { errorText, h, navigate, VIEW_TEXT, type Cleanup } from './dom';
import { replaceView } from './process';

const A4_INTERVAL_MS = 500;
/** Altura do quadro girado usado para mostrar, achar a pose e a A4. */
const FRAME_H = 720;
const VOICE_MIN_GAP_MS = 3000;
const SHOTS = 3;
const SHOT_GAP_MS = 700;
/** Costas: só quadro inteiro e nível. */
const BACK_CHECKS = new Set<GuideIssue>(['no_person', 'not_full_body', 'phone_tilted']);

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const OUTLINE = {
  front: 'M32 40H68M35 40L38 100M65 40L62 100M38 100H62M40 100L42 190M60 100L58 190M32 40L18 100M68 40L82 100',
  side: 'M50 32V100M50 42H78M50 100L48 190M50 100L54 190',
};

function poseOutline(view: View): HTMLElement {
  const el = h('div', { class: 'cam-outline' });
  const d = view === 'side' ? OUTLINE.side : OUTLINE.front;
  el.innerHTML = `<svg viewBox="0 0 100 200" preserveAspectRatio="xMidYMid meet">
    <circle cx="50" cy="22" r="10" /><path d="${d}" /></svg>`;
  return el;
}

export async function captureScreen(root: HTMLElement, params: string[]): Promise<Cleanup | void> {
  const [sessionId, viewParam] = params;
  const view = viewParam as View;
  const [settings, session] = await Promise.all([getSettings(), getSession(sessionId)]);
  if (!settings) return navigate('/setup');
  if (!session) return navigate('/');

  // O vídeo é só a fonte (pode chegar deitado); a tela mostra o quadro já girado no canvas.
  const video = h('video', { class: 'cam-source', playsInline: true, muted: true, autoplay: true });
  const view_ = h('canvas', { class: 'cam-video' });
  const issueEl = h('p', { class: 'cam-issue' }, 'Iniciando câmera…');
  const countEl = h('p', { class: 'cam-count', hidden: true });
  root.append(h('div', { class: 'cam' },
    video, view_, poseOutline(view),
    h('p', { class: 'cam-view' }, VIEW_TEXT[view]),
    issueEl, countEl,
    h('button', { class: 'cam-close', onclick: () => navigate(`/new/${sessionId}`) }, 'Cancelar'),
  ));

  let cam: CameraHandle | null = null;
  let raf = 0;
  let stopTilt: () => void = () => {};
  const stopDevices = () => {
    cancelAnimationFrame(raf);
    void closeStillFrame();
    cam?.stop();
    cam = null;
    stopTilt();
  };
  const cleanup = () => {
    stopDevices();
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  };
  const fail = (text: string) => {
    stopDevices();
    issueEl.textContent = text;
    issueEl.classList.add('error');
  };

  try {
    issueEl.textContent = 'Carregando modelos…';
    await initVision();
    if (!root.isConnected) return cleanup;
    issueEl.textContent = 'Iniciando câmera…';
    cam = await startCamera(video);
  } catch (err) {
    fail(`Câmera indisponível: ${errorText(err)}`);
    return cleanup;
  }
  if (!root.isConnected) { cleanup(); return; }

  let tilt: number | null = null;
  stopTilt = watchTilt((deg) => { tilt = deg; });

  const handle = cam;
  let lock = new RotationLock(handle.width, handle.height);
  let lockLandscape = handle.width > handle.height;
  const probe = new OffscreenCanvas(1, 1);
  // Cópia só para ler pixels da A4 (a 500 ms): a tela visível fica na GPU, sem leitura.
  const a4Canvas = new OffscreenCanvas(1, 1);
  const a4Ctx = a4Canvas.getContext('2d', { willReadFrequently: true });
  let searching = false;
  let a4: Quad | null = null;
  let lastA4At = -Infinity;
  const detectFrameA4 = (landmarks: Landmarks | null) => {
    if (!a4Ctx) return;
    a4Canvas.width = view_.width;
    a4Canvas.height = view_.height;
    a4Ctx.drawImage(view_, 0, 0);
    const { width, height, data } = a4Ctx.getImageData(0, 0, a4Canvas.width, a4Canvas.height);
    a4 = detectA4({ width, height, data }, landmarks ? personBox(landmarks, 1, width, height) : undefined);
  };

  const timer = new ReadyTimer();
  let lastKey: GuideIssue | 'ready' | null = null;
  let lastSayAt = -Infinity;
  let shooting = false;

  const processShots = async (shots: { blob: Blob; tilt: number | null }[]) => {
    await replaceView(session, settings, view, shots.map((s) => ({ file: s.blob, phoneTiltDeg: s.tilt })), 'capture',
      (i, n) => { issueEl.textContent = `Processando foto ${i + 1} de ${n}…`; });
    if (root.isConnected) navigate(`/new/${session.id}`);
  };

  const shoot = async () => {
    say('Parado');
    issueEl.textContent = 'Parado';
    countEl.hidden = false;
    for (const n of [3, 2, 1]) {
      countEl.textContent = String(n);
      beep();
      await sleep(1000);
      if (!root.isConnected) return;
    }
    countEl.hidden = true;
    const shots: { blob: Blob; tilt: number | null }[] = [];
    for (let i = 0; i < SHOTS; i++) {
      if (i > 0) await sleep(SHOT_GAP_MS);
      if (!cam || !root.isConnected) return;
      const shotTilt = tilt;
      shots.push({ blob: await cam.takePhoto(lock.display()), tilt: shotTilt });
      beep();
    }
    stopDevices();
    say('Pronto');
    await processShots(shots);
  };

  const tick = (now: number) => {
    if (!root.isConnected) return cleanup();
    if (shooting) return;
    try {
      // O Android pode pausar o vídeo escondido: retoma.
      if (video.paused) void video.play().catch(() => {});
      // Se a câmera mudar de deitada para em pé (ou o contrário), procura a rotação de novo.
      if ((handle.width > handle.height) !== lockLandscape) {
        lockLandscape = handle.width > handle.height;
        lock = new RotationLock(handle.width, handle.height);
      }
      handle.drawFrame(view_, lock.display(), FRAME_H);
      if (!lock.locked) {
        // Procurando a rotação: testa um candidato por vez, em quadros isolados (modo imagem).
        if (!searching) {
          searching = true;
          const current = lock;
          const tried = current.next();
          handle.drawFrame(probe, tried, FRAME_H);
          analyzeStillFrame(probe, probe.width, probe.height)
            .then((found) => current.report(tried, isUprightPerson(found, probe.width, probe.height)))
            .catch(() => current.report(tried, false))
            .finally(() => {
              searching = false;
              if (current.locked) void closeStillFrame(); // detector de busca não é mais preciso
            });
        }
      }
      const landmarks = lock.locked ? analyzeVideoFrame(view_, view_.width, view_.height, now) : null;
      if (lock.locked && now - lastA4At >= A4_INTERVAL_MS) {
        lastA4At = now;
        detectFrameA4(landmarks);
      }
      let issues = evaluateFrame({
        view, a4, frameW: view_.width, frameH: FRAME_H, tiltDeg: tilt, landmarks,
        referenceA4LongPx: settings.referenceA4LongPx, travel: session.kind === 'travel',
      });
      if (view === 'back') issues = issues.filter((i) => BACK_CHECKS.has(i));
      const key: GuideIssue | 'ready' = issues.length > 0 ? issues[0] : 'ready';
      const text = !lock.locked
        ? 'Ajustando a câmera: fique de corpo inteiro no quadro'
        : key === 'ready' ? 'Tudo certo: fique parado' : ISSUE_TEXT[key];
      issueEl.textContent = text;
      issueEl.classList.toggle('ready', key === 'ready');
      if (key !== lastKey && now - lastSayAt >= VOICE_MIN_GAP_MS) {
        lastKey = key;
        if (key !== 'ready') {
          say(text);
          lastSayAt = now;
        }
      }
      if (timer.update(key === 'ready', now)) {
        shooting = true;
        shoot().catch((err) => fail(`Falha na captura: ${errorText(err)}`));
        return;
      }
    } catch (err) {
      fail(`Falha na análise da câmera: ${errorText(err)}`);
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return cleanup;
}

/** Pares de pontos MediaPipe ligados no "boneco" (braços, pernas, mãos e pés). */
const LIMBS: [number, number][] = [
  [11, 13], [13, 15], [15, 19], [12, 14], [14, 16], [16, 20],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32],
];

/**
 * Sem silhueta ao vivo: um "boneco" desenhado a partir dos pontos do corpo (membros como faixas
 * grossas, tronco e cabeça preenchidos) faz o papel de máscara da pessoa, para a busca da A4 não
 * confundir pele ou roupa com a folha, sem cobrir a parede ao lado da mão.
 */
export function personBox(landmarks: Landmarks, scale: number, width: number, height: number): Mask {
  const p = landmarks.map((l) => ({ x: l.x * scale, y: l.y * scale }));
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  // De perfil os ombros se sobrepõem: o tronco dá a escala do corpo quando a largura some.
  const torsoLen = Math.hypot(mid(p[11], p[12]).x - mid(p[23], p[24]).x, mid(p[11], p[12]).y - mid(p[23], p[24]).y);
  const shoulderW = Math.hypot(p[11].x - p[12].x, p[11].y - p[12].y);
  const r = Math.max(3, 0.22 * shoulderW, 0.12 * torsoLen);
  const data = new Uint8Array(width * height);
  const segment = (a: { x: number; y: number }, b: { x: number; y: number }, rad: number) => {
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - rad)), x1 = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x) + rad));
    const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - rad)), y1 = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y) + rad));
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
        if (Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy)) <= rad) data[y * width + x] = 1;
      }
    }
  };
  for (const [i, j] of LIMBS) segment(p[i], p[j], r);
  // Tronco: faixa grossa entre o meio dos ombros e o meio dos quadris.
  const torsoR = Math.max(r, 0.6 * shoulderW, 0.32 * torsoLen);
  segment(mid(p[11], p[12]), mid(p[23], p[24]), torsoR);
  // Cabeça e pescoço: do nariz até o meio dos ombros.
  segment(p[0], mid(p[11], p[12]), Math.max(r, 0.45 * shoulderW, 0.25 * torsoLen));
  return { width, height, data };
}
