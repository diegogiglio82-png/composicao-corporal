import { readExif } from '../importer/exif';
import { detectA4 } from '../measure/a4';
import { quadSidesPx } from '../measure/scale';
import { normalizePhoto } from '../vision/normalize';
import { analyzeImageRobust, closeProbes, initVision, probePose, toRGBAImage } from '../vision/vision';
import { errorText, h, type Screen } from './dom';

/**
 * Tela de diagnóstico: mede, no próprio aparelho, cada passo da importação de uma foto e
 * da câmera ao vivo, e monta um relatório em texto para copiar e enviar. Não guarda nada.
 */
export const diagnosticScreen: Screen = (root) => {
  const lines: string[] = [];
  const report = h('textarea', { class: 'diag-report', readOnly: true, rows: 18 });
  const log = (s: string) => { lines.push(s); report.value = lines.join('\n'); };
  const video = h('video', { class: 'diag-video', playsInline: true, muted: true });
  let stream: MediaStream | null = null;
  let cameraRun = 0;
  const stopCamera = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; };

  const device = () => {
    const o = screen.orientation;
    log(`== Aparelho ==`);
    log(`UA: ${navigator.userAgent}`);
    log(`tela: ${screen.width}x${screen.height} dpr ${devicePixelRatio} janela ${innerWidth}x${innerHeight}`);
    log(`orientação: ${o?.type ?? '?'} ângulo ${o?.angle ?? '?'}`);
  };

  const testPhoto = async (file: File) => {
    log(`\n== Foto: ${file.name} (${file.type || 'sem tipo'}, ${Math.round(file.size / 1024)} KB) ==`);
    let bitmap: ImageBitmap | null = null;
    try {
      const exif = await readExif(file);
      log(`EXIF: ${JSON.stringify(exif)}`);
      for (const orientation of ['none', 'from-image'] as const) {
        const b = await createImageBitmap(file, { imageOrientation: orientation });
        log(`bitmap (${orientation === 'none' ? 'sem rotação' : 'com EXIF'}): ${b.width}x${b.height}`);
        b.close();
      }
      const n = await normalizePhoto(file);
      bitmap = n.bitmap;
      log(`normalizada: ${n.width}x${n.height}`);
      for (const d of ['GPU', 'CPU'] as const) {
        if (!root.isConnected) return;
        log(`pose ${d}: ${JSON.stringify(await probePose(n.bitmap, d))}`);
      }
      await initVision();
      const a = await analyzeImageRobust(n.bitmap);
      log(`pipeline do app: ${a ? 'corpo encontrado' : 'CORPO NÃO ENCONTRADO'}`);
      const q = detectA4(toRGBAImage(n.bitmap), a?.mask);
      if (q) {
        const s = quadSidesPx(q);
        log(`A4: lados ${s.longPx.toFixed(1)} x ${s.shortPx.toFixed(1)} px`);
      } else log('A4: não encontrada');
    } catch (err) {
      log(`ERRO: ${errorText(err)}`);
    } finally {
      bitmap?.close();
    }
  };

  const testCamera = async (constraints: MediaTrackConstraints, label: string) => {
    stopCamera();
    const run = ++cameraRun;
    log(`\n== Câmera (${label}) ==`);
    let own: MediaStream | null = null;
    try {
      own = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
      if (run !== cameraRun || !root.isConnected) return;
      stream = own;
      const track = own.getVideoTracks()[0];
      video.srcObject = own;
      const t0 = performance.now();
      const dims = (ev: string) => log(`${Math.round(performance.now() - t0)} ms ${ev}: video ${video.videoWidth}x${video.videoHeight}`);
      video.addEventListener('loadedmetadata', () => dims('loadedmetadata'), { once: true });
      const onResize = () => dims('resize');
      video.addEventListener('resize', onResize);
      await video.play();
      dims('play');
      for (const ms of [250, 500, 1000, 2000, 3000]) {
        await new Promise((r) => setTimeout(r, ms - (performance.now() - t0) > 0 ? ms - (performance.now() - t0) : 0));
        dims(`t+${ms}`);
      }
      video.removeEventListener('resize', onResize);
      log(`track.getSettings: ${JSON.stringify(track.getSettings())}`);
      log(`orientação agora: ${screen.orientation?.type ?? '?'} ${screen.orientation?.angle ?? '?'}`);
    } catch (err) {
      log(`ERRO: ${errorText(err)}`);
    } finally {
      own?.getTracks().forEach((t) => t.stop());
      if (run === cameraRun) stopCamera();
    }
  };

  const fileInput = h('input', {
    type: 'file', accept: 'image/*', multiple: true, hidden: true,
    onchange: async () => {
      for (const f of Array.from(fileInput.files ?? [])) await testPhoto(f);
      fileInput.value = '';
    },
  });

  const copy = async () => {
    try { await navigator.clipboard.writeText(report.value); copyBtn.textContent = 'Copiado!'; }
    catch { report.select(); copyBtn.textContent = 'Selecione e copie o texto'; }
  };
  const copyBtn = h('button', { onclick: () => void copy() }, 'Copiar relatório');

  root.append(
    h('header', { class: 'topbar' }, h('a', { href: '#/' }, '← Voltar'), h('h1', null, 'Diagnóstico')),
    h('main', { class: 'page' },
      h('p', null, 'Use para descobrir por que algo não funciona neste celular. Nada é salvo nem enviado: o relatório fica nesta tela para você copiar.'),
      h('button', { class: 'primary', onclick: () => fileInput.click() }, '1. Testar fotos (escolha 1 de frente e 1 de perfil)'),
      h('button', { onclick: () => void testCamera({ facingMode: 'environment', width: { ideal: 2160 }, height: { ideal: 3840 } }, 'como o app pede') }, '2. Testar câmera (como o app pede)'),
      h('button', { onclick: () => void testCamera({ facingMode: 'environment' }, 'sem tamanho') }, '3. Testar câmera (sem pedir tamanho)'),
      video, fileInput, report, copyBtn,
    ),
  );
  device();
  return () => { cameraRun++; stopCamera(); void closeProbes(); };
};
