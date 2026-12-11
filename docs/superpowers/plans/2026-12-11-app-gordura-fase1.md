# App de % de gordura por fotos — Plano de implementação (Fase 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PWA instalável no Samsung S24 que captura (guiada) ou importa fotos de frente/perfil/costas, mede pescoço/cintura/quadril pela silhueta, calcula o % de gordura bruto (Marinha dos EUA), guarda tudo no celular com backup em arquivo, e funciona offline — pronta antes da bioimpedância (~2026-12-25).

**Architecture:** App estático (Vite + TypeScript, sem framework de UI) hospedado no GitHub Pages. Toda a visão computacional roda no navegador com MediaPipe Tasks Vision (PoseLandmarker com máscara de segmentação). A lógica de medição é composta de funções puras em `src/measure/` (testadas com Vitest); a camada de visão, câmera, armazenamento e telas consome essas funções.

**Tech Stack:** Vite 6, TypeScript 5, Vitest, `@mediapipe/tasks-vision`, `vite-plugin-pwa`, `idb`, `fflate`, `exifr`, `fake-indexeddb` (testes), GitHub Actions + GitHub Pages.

**Spec:** `docs/2026-12-11-medicao-gordura-por-fotos-design.md`

**Fora desta fase (plano da Fase 2):** calibragem aplicada ao histórico, gráficos, média móvel, comparação lado a lado, refinamentos do modo viagem. A Fase 1 já **registra** a leitura da bioimpedância e guarda valores brutos para que a Fase 2 calibre retroativamente.

## Global Constraints

- Nenhuma foto ou medida sai do celular: zero `fetch`/upload de dados do usuário. Únicos downloads de rede: arquivos do próprio app e modelos (servidos do mesmo domínio do GitHub Pages).
- Funciona offline após a primeira abertura (service worker faz cache de app + modelos + wasm).
- Alvo: Chrome para Android no Samsung Galaxy S24; orientação retrato.
- Toda foto é normalizada para **2000 px de altura** (JPEG qualidade 0.92) antes de medir e é essa versão que se armazena — reprocessar dá o mesmo resultado.
- Setup padrão: `cameraToWallCm = 267.3` (9 × 29,7), `heelsToWallCm = 29.7`, `bodyOffsetCm = 10`. Folha A4: 29,7 × 21,0 cm.
- Fórmula da Marinha (cm): Homem `495 / (1.0324 − 0.19077·log10(cintura − pescoço) + 0.15456·log10(altura)) − 450`; Mulher `495 / (1.29579 − 0.35004·log10(cintura + quadril − pescoço) + 0.22100·log10(altura)) − 450`.
- Circunferência = perímetro da elipse (Ramanujan) com eixos largura (frente) e profundidade (perfil).
- Limites iniciais de QC: A4 ±3% (sessão normal) / ±15% (viagem); altura ±2%; celular nivelado ±2°; ombros/quadril inclinados > 3°; irregularidade de máscara > 8%; deriva de circunferência > 4% vs média das 3 últimas sessões.
- Valor da sessão = **mediana** das fotos válidas por pose.
- Textos da interface em português do Brasil. Código e identificadores em inglês.
- Repositório: pasta do projeto (`C:\Users\diego\OneDrive\Desktop\Composição_Corporal`), repo GitHub público `composicao-corporal` na conta `diegogiglio82-png`; `base` do Vite = `/composicao-corporal/`.

## Review Focus

1. **Foto sem pessoa / pessoa cortada / pessoa pequena demais** → a medição não pode retornar números; deve gerar erro legível ("corpo não encontrado inteiro"). Teste em Task 5 (`measurePhoto` com landmarks de baixa visibilidade).
2. **Braços encostados no tronco na foto de frente** → a "corrida" central de pixels engloba os braços e infla a cintura; deve ser sinalizado `arms_touching` e a foto descartada. Teste em Task 5.
3. **A4 não detectada** (luz ruim, folha parcialmente coberta) → sessão não trava: o usuário marca os 4 cantos manualmente. Teste do caminho `a4 = null` em Task 4 e fluxo manual em Task 10.
4. **Todas as fotos de uma pose reprovadas no QC** → a sessão não produz % e explica por quê, em vez de usar a "menos pior". Teste em Task 5 (`measureSession`).
5. **Armazenamento apagado pelo navegador / troca de celular** → backup exporta e importa sem perda (round-trip). Teste em Task 7; app pede `navigator.storage.persist()`.

---

## Estrutura de arquivos

```
index.html                    shell do app
vite.config.ts                Vite + PWA + base path
vitest.config.ts
scripts/fetch-models.mjs      copia wasm do node_modules e baixa .task para public/models
public/models/                pose_landmarker_heavy.task, pose_landmarker_lite.task, wasm/*
public/icons/                 ícones do PWA (192, 512)
.github/workflows/deploy.yml  build + deploy no Pages
src/
  main.ts                     boot, roteador por hash
  styles.css
  measure/types.ts            tipos compartilhados
  measure/navy.ts             fórmula da Marinha
  measure/ellipse.ts          perímetro de elipse
  measure/mask.ts             geometria da máscara (corridas, faixas, extremos)
  measure/levels.ts           níveis de pescoço/cintura/quadril
  measure/a4.ts               detecção da A4
  measure/scale.ts            cm/px com correção de profundidade
  measure/photo.ts            medição de uma foto + QC por foto
  measure/session.ts          mediana das fotos, circunferências, % bruto, QC de sessão
  vision/vision.ts            wrapper MediaPipe (imagem e vídeo)
  vision/normalize.ts         normalização para 2000 px
  capture/guide.ts            avaliação pura de um frame ao vivo
  capture/camera.ts           getUserMedia + foto
  capture/orientation.ts      inclinação do celular
  capture/voice.ts            fala/bipe
  importer/exif.ts            leitura e comparação de EXIF
  store/db.ts                 IndexedDB
  store/backup.ts             ZIP export/import
  ui/setup.ts  ui/home.ts  ui/session-new.ts  ui/capture.ts  ui/result.ts  ui/reference.ts  ui/overlay.ts  ui/dom.ts
tests/                        espelha src/
```

---

### Task 1: Projeto, tipos e matemática básica

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts` (sem PWA ainda), `vitest.config.ts`, `index.html`, `src/main.ts`, `.gitignore`, `src/measure/types.ts`, `src/measure/navy.ts`, `src/measure/ellipse.ts`
- Test: `tests/measure/navy.test.ts`, `tests/measure/ellipse.test.ts`

**Interfaces:**
- Produces (`src/measure/types.ts`):
  ```ts
  export type Sex = 'M' | 'F';
  export type View = 'front' | 'side' | 'back';
  export interface Point { x: number; y: number }
  export type Quad = [Point, Point, Point, Point];          // TL, TR, BR, BL
  export interface Mask { width: number; height: number; data: Uint8Array } // 1 = pessoa
  export interface Landmark { x: number; y: number; visibility: number }    // em pixels
  export type Landmarks = Landmark[];                         // 33 índices MediaPipe Pose
  export interface Setup { cameraToWallCm: number; heelsToWallCm: number; bodyOffsetCm: number }
  export interface Levels { neckY: number; waistY: number; hipY: number }
  export type QcFlag = 'no_person' | 'a4_missing' | 'a4_size' | 'height' | 'tilt_pose'
    | 'arms_touching' | 'side_rotated' | 'phone_tilt' | 'mask_irregular' | 'exif_changed';
  export const DEFAULT_SETUP: Setup = { cameraToWallCm: 267.3, heelsToWallCm: 29.7, bodyOffsetCm: 10 };
  export const A4_LONG_CM = 29.7, A4_SHORT_CM = 21.0;
  ```
- Produces: `navyBodyFat(sex: Sex, heightCm: number, neckCm: number, waistCm: number, hipCm?: number): number` (lança `Error` se o argumento do log for ≤ 0 ou se `sex==='F'` sem `hipCm`); `ellipseCircumference(widthCm: number, depthCm: number): number`.

- [ ] **Step 1:** `git init`; `.gitignore` com `node_modules`, `dist`, `public/models/*.task`, `public/models/wasm`. `npm init -y`; instalar `vite typescript vitest` como dev. Scripts: `dev`, `build` (`tsc --noEmit && vite build`), `test` (`vitest run`).
- [ ] **Step 2: Testes que falham**
  ```ts
  expect(navyBodyFat('M', 178, 38, 85)).toBeCloseTo(16.436, 2);
  expect(navyBodyFat('F', 165, 32, 70, 95)).toBeCloseTo(24.856, 2);
  expect(() => navyBodyFat('M', 178, 40, 39)).toThrow();
  expect(() => navyBodyFat('F', 165, 32, 70)).toThrow();
  expect(ellipseCircumference(30, 20)).toBeCloseTo(79.327, 2);
  expect(ellipseCircumference(20, 20)).toBeCloseTo(62.832, 2); // círculo = π·d
  ```
- [ ] **Step 3:** `npm test` → FAIL (módulos inexistentes).
- [ ] **Step 4:** Implementar `types.ts`, `navy.ts`, `ellipse.ts`; `index.html` mínimo com `<div id="app">` e `src/main.ts` vazio.
- [ ] **Step 5:** `npm test` → PASS; `npm run build` → sem erros.
- [ ] **Step 6:** Commit `feat: scaffold, tipos, fórmula da Marinha e elipse`.

---

### Task 2: Geometria da máscara

**Files:** Create `src/measure/mask.ts`; Test `tests/measure/mask.test.ts`, helper `tests/helpers/masks.ts` (`makeMask(w, h, fill: (x,y)=>boolean): Mask`).

**Interfaces:**
- Consumes: `Mask` (Task 1).
- Produces:
  - `runAt(mask: Mask, y: number, cx: number): { left: number; right: number; width: number } | null` — a sequência contínua de pixels de pessoa na linha `y` que contém `cx`; `null` se `cx` não é pessoa. `width = right − left + 1`.
  - `bandWidths(mask: Mask, yCenter: number, halfBandPx: number, cx: number): number[]` — larguras de `runAt` para cada linha em `[yCenter−halfBandPx, yCenter+halfBandPx]`, ignorando `null`.
  - `median(values: number[]): number` (lança em array vazio).
  - `extremeRow(mask: Mask, y0: number, y1: number, cx: number, mode: 'min' | 'max'): number` — linha com menor/maior `runAt().width` no intervalo; usa a média móvel de 5 linhas para não pegar ruído.
  - `silhouetteExtent(mask: Mask): { top: number; bottom: number } | null`.

- [ ] **Step 1: Testes que falham**
  - Retângulo x∈[40,59] em máscara 100×100: `runAt(m, 50, 50)` → `{left:40,right:59,width:20}`; `runAt(m, 50, 10)` → `null`.
  - Dois blocos separados (tronco x∈[40,59], "braço" x∈[62,66]): `runAt(m,50,50).width === 20` (braço não conta).
  - "Ampulheta" com largura `20 + |y−50|` na coluna central: `extremeRow(m, 20, 80, 50, 'min')` ∈ [49,51]; `'max'` no intervalo [20,50] → ∈ [20,22].
  - `median([3,1,2]) === 2`, `median([1,2,3,4]) === 2.5`.
  - `silhouetteExtent` de máscara vazia → `null`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar `mask.ts`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: geometria da máscara`.

---

### Task 3: Níveis de medida

**Files:** Create `src/measure/levels.ts`; Test `tests/measure/levels.test.ts`.

**Interfaces:**
- Consumes: `Mask`, `Landmarks`, `Levels`, `Sex` (Task 1); `extremeRow` (Task 2).
- Produces:
  - Índices: `LM = { nose:0, mouthL:9, mouthR:10, shoulderL:11, shoulderR:12, wristL:15, wristR:16, hipL:23, hipR:24, ankleL:27, ankleR:28 }` exportado.
  - `bodyAxis(lm: Landmarks): { shoulderY: number; hipY: number; mouthY: number; cx: number }` — médias dos pares; `cx` = média dos x de ombros e quadris.
  - `findLevels(mask: Mask, lm: Landmarks, sex: Sex, waistRatio: number): Levels`.

Regras (T = `hipY − shoulderY`; M = `shoulderY − mouthY`):
- Pescoço: `extremeRow(min)` em `[mouthY + 0.35·M, shoulderY − 0.15·M]`.
- Cintura: `sex==='M'` → `shoulderY + waistRatio·T` (padrão do app `waistRatio = 0.78`, confirmado pelo usuário na 1ª sessão); `sex==='F'` → `extremeRow(min)` em `[shoulderY + 0.55·T, shoulderY + 0.85·T]`.
- Quadril: `extremeRow(max)` em `[hipY − 0.10·T, hipY + 0.25·T]`.

- [ ] **Step 1: Testes que falham** — máscara sintética de "boneco" (cabeça, pescoço estreito em y∈[95,110], tronco, quadril largo em y∈[265,285]) com landmarks coerentes (mouthY=70, shoulderY=120, hipY=250):
  - `findLevels(m, lm, 'M', 0.78).waistY` = `120 + 0.78·130` (±0.5).
  - `neckY` ∈ [95,110]; `hipY` ∈ [265,285].
  - Para `'F'` com cintura mais estreita em y=210: `waistY` ∈ [207,213].
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: níveis de pescoço, cintura e quadril`.

---

### Task 4: Detecção da A4 e escala

**Files:** Create `src/measure/a4.ts`, `src/measure/scale.ts`; Test `tests/measure/a4.test.ts`, `tests/measure/scale.test.ts`.

**Interfaces:**
- Consumes: `Quad`, `Mask`, `Setup`, `A4_LONG_CM`, `A4_SHORT_CM` (Task 1).
- Produces:
  - `interface RGBAImage { width: number; height: number; data: Uint8ClampedArray }` (compatível com `ImageData`).
  - `detectA4(img: RGBAImage, personMask?: Mask): Quad | null`.
  - `quadSidesPx(q: Quad): { longPx: number; shortPx: number }` — média dos dois lados longos e dos dois curtos.
  - `cmPerPxWall(q: Quad): number` — média de `A4_LONG_CM/longPx` e `A4_SHORT_CM/shortPx`.
  - `bodyScale(cmPerPxAtWall: number, setup: Setup): number` = `cmPerPxAtWall · (cameraToWallCm − heelsToWallCm − bodyOffsetCm) / cameraToWallCm`.
  - `estimatedHeightCm(mask: Mask, cmPerPx: number): number | null` (via `silhouetteExtent`).

Algoritmo da A4 (o restante fica a critério do implementador): reduzir para ~480 px de altura; marcar pixels claros e pouco saturados (luminância > média + 1,0·desvio e `max(r,g,b) − min(r,g,b) < 40`); excluir pixels dentro de `personMask`; componentes conexos; aceitar componente com preenchimento do bounding box ≥ 0,85, razão lado longo/curto em 1,414 ± 0,12 e área entre 0,1% e 8% da imagem; se vários, o de maior área. Retornar os cantos do bounding box escalados para a resolução original.

- [ ] **Step 1: Testes que falham**
  - Imagem 600×800 cinza (120) com retângulo branco 84×119 em (400,300): `detectA4` retorna quad com cantos a ≤ 3 px de (400,300),(483,300),(483,418),(400,418).
  - Mesmo retângulo coberto por `personMask` → `null`. Quadrado branco 100×100 → `null` (proporção errada). Imagem sem branco → `null`.
  - `cmPerPxWall` de um quad 210×297 px → `0.1` (±1e-6).
  - `bodyScale(0.1, DEFAULT_SETUP)` → `0.085148` (±1e-5).
  - `estimatedHeightCm` com silhueta de 1000 px e 0.178 cm/px → `178` (±0.2).
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: detecção da A4 e escala com correção de profundidade`.

---

### Task 5: Medição de foto e de sessão, com QC

**Files:** Create `src/measure/photo.ts`, `src/measure/session.ts`; Test `tests/measure/photo.test.ts`, `tests/measure/session.test.ts`.

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  ```ts
  export interface PhotoInput {
    photoId: string; view: 'front' | 'side'; mask: Mask; landmarks: Landmarks;
    a4: Quad | null; phoneTiltDeg: number | null;
  }
  export interface PhotoContext {
    sex: Sex; heightCm: number; setup: Setup; waistRatio: number;
    referenceA4LongPx: number | null; travel: boolean;
  }
  export interface PhotoMeasure {
    photoId: string; view: 'front' | 'side'; levels: Levels | null; cmPerPx: number | null;
    neckCm: number | null; waistCm: number | null; hipCm: number | null; // largura (frente) ou profundidade (perfil)
    flags: QcFlag[]; valid: boolean;
  }
  export function measurePhoto(input: PhotoInput, ctx: PhotoContext): PhotoMeasure;

  export interface SessionResult {
    widths: { neck: number; waist: number; hip: number };
    depths: { neck: number; waist: number; hip: number };
    circumferences: { neck: number; waist: number; hip: number };
    bodyFatRaw: number;
    usedPhotoIds: string[]; discardedPhotoIds: string[];
    sessionFlags: ('drift')[];
  }
  export type SessionOutcome = { ok: true; result: SessionResult } | { ok: false; reason: 'no_valid_front' | 'no_valid_side' };
  export function measureSession(photos: PhotoMeasure[], ctx: PhotoContext, previous: SessionResult[]): SessionOutcome;
  ```

Regras de `measurePhoto`:
- `no_person` se qualquer um de nariz, ombros, quadris, tornozelos tiver `visibility < 0.5` ou se `silhouetteExtent` for `null` → `valid=false`, medidas `null`.
- Escala: com `a4`, `bodyScale(cmPerPxWall(a4), setup)`; sem `a4`, escala pela altura (`heightCm / alturaEmPx`) + flag `a4_missing` (foto continua **válida**: a escala pela altura é fallback aceitável).
- `a4_size`: `|longPx/referenceA4LongPx − 1|` > 0,03 (ou > 0,15 se `travel`) → inválida. Se `referenceA4LongPx` é `null`, não checa.
- `height`: `|estimatedHeightCm/heightCm − 1| > 0,02` → inválida (só quando a escala veio da A4).
- `tilt_pose`: ângulo da linha dos ombros ou dos quadris > 3° (só `front`) → inválida.
- `arms_touching` (só `front`): para cada pulso, `runAt(mask, wrist.y, cx)` contém `wrist.x` → inválida.
- `side_rotated` (só `side`): `|shoulderL.x − shoulderR.x| / (shoulderY − mouthY) > 0,6` → inválida.
- `phone_tilt`: `phoneTiltDeg !== null && > 2` → inválida.
- `mask_irregular`: em cada nível, `(max − min)/mediana` de `bandWidths` (meia-faixa = 0,5 cm em px) > 0,08 → flag, foto continua válida.
- Medida de cada nível = `median(bandWidths(...)) · cmPerPx`.

Regras de `measureSession`: mediana por nível entre as fotos válidas de cada vista; sem válida de frente/perfil → `ok:false`; circunferências com `ellipseCircumference`; `bodyFatRaw = navyBodyFat(...)`; flag `drift` se qualquer circunferência diferir > 4% da média das 3 últimas `previous` (só se houver ≥ 1).

- [ ] **Step 1: Testes que falham** (reutilizar o boneco sintético da Task 3, frente e perfil, com A4 sintética e escala conhecida):
  - Foto de frente válida: `waistCm` = largura sintética × escala (±1%), `flags` vazio, `valid=true`.
  - Tornozelo com `visibility 0.2` → `flags` contém `no_person`, `valid=false`, `waistCm=null`.
  - Pulso dentro do tronco → `arms_touching`, `valid=false`.
  - `a4=null` → `a4_missing`, `valid=true`, escala pela altura.
  - `referenceA4LongPx` 5% maior → `a4_size` inválida; com `travel:true` → válida.
  - `phoneTiltDeg: 3` → `phone_tilt`.
  - Sessão: 3 frentes com cinturas 30/31/40 cm + 1 perfil → `widths.waist === 31`.
  - Sessão só com frentes inválidas → `{ok:false, reason:'no_valid_front'}`.
  - Sessão com cintura 5% acima da média das 3 anteriores → `sessionFlags` contém `drift`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: medição de foto e sessão com controle de qualidade`.

---

### Task 6: Visão computacional (MediaPipe) e normalização

**Files:** Create `scripts/fetch-models.mjs`, `src/vision/vision.ts`, `src/vision/normalize.ts`; Modify `package.json` (script `models`, e `predev`/`prebuild` chamando `models`).

**Interfaces:**
- Consumes: `Mask`, `Landmarks` (Task 1).
- Produces:
  - `normalizePhoto(file: Blob): Promise<{ blob: Blob; bitmap: ImageBitmap; width: number; height: number }>` — redimensiona para 2000 px de altura (respeitando orientação EXIF via `createImageBitmap(file, { imageOrientation: 'from-image' })`), JPEG 0.92.
  - `initVision(): Promise<void>` — carrega `FilesetResolver` de `${import.meta.env.BASE_URL}models/wasm` e dois `PoseLandmarker`: heavy (`runningMode:'IMAGE'`, `outputSegmentationMasks:true`) e lite (`runningMode:'VIDEO'`, sem máscara).
  - `analyzeImage(bitmap: ImageBitmap): { landmarks: Landmarks; mask: Mask } | null` — converte landmarks normalizados para pixels; máscara float → `Uint8Array` com limiar 0.5; `null` se nenhuma pose.
  - `analyzeVideoFrame(video: HTMLVideoElement, tsMs: number): Landmarks | null`.
  - `toRGBAImage(bitmap: ImageBitmap): RGBAImage` (via `OffscreenCanvas`).

- [ ] **Step 1:** `npm i @mediapipe/tasks-vision`. `fetch-models.mjs`: copia `node_modules/@mediapipe/tasks-vision/wasm/*` para `public/models/wasm/`; baixa, se ainda não existirem, `pose_landmarker_heavy.task` e `pose_landmarker_lite.task` de `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_{heavy,lite}/float16/latest/pose_landmarker_{heavy,lite}.task` para `public/models/`. O workflow de deploy roda o mesmo script.
- [ ] **Step 2:** `npm run models` → arquivos presentes em `public/models/` (heavy ~30 MB, lite ~6 MB).
- [ ] **Step 3:** Implementar `normalize.ts` e `vision.ts`. Sem teste unitário (depende de WebGL/wasm); verificação no Step 4.
- [ ] **Step 4:** Página temporária `debug.html` (não incluída no build: fora de `rollupOptions.input`) que carrega uma foto escolhida pelo usuário, roda `analyzeImage` + `detectA4`, e desenha máscara/landmarks/A4. `npm run dev`, abrir no navegador com uma foto de corpo inteiro (o implementador pode usar uma foto de banco de imagens gratuita para teste) e confirmar visualmente máscara e landmarks alinhados. `npm run build` sem erros.
- [ ] **Step 5:** Commit `feat: visão computacional com MediaPipe e normalização de fotos`.

---

### Task 7: Armazenamento local e backup

**Files:** Create `src/store/db.ts`, `src/store/backup.ts`; Test `tests/store/db.test.ts`, `tests/store/backup.test.ts`.

**Interfaces:**
- Consumes: `PhotoMeasure`, `SessionResult` (Task 5), `Setup`, `Sex`, `View` (Task 1).
- Produces:
  ```ts
  export interface ExifInfo { model: string | null; focalLength: number | null; width: number; height: number }
  export interface Settings {
    sex: Sex; heightCm: number; birthDate: string; setup: Setup;
    waistRatio: number; waistRatioConfirmed: boolean;
    referenceA4LongPx: number | null; referenceExif: ExifInfo | null;
  }
  export interface StoredPhoto { id: string; sessionId: string; view: View; source: 'capture' | 'import'; phoneTiltDeg: number | null; exif: ExifInfo | null; a4: Quad | null; a4Manual: boolean }
  export interface Session {
    id: string; date: string; createdAt: string; kind: 'normal' | 'travel' | 'test';
    photos: StoredPhoto[]; measures: PhotoMeasure[];
    result: SessionResult | null; failureReason: string | null; acceptedWithWarnings: boolean;
  }
  export interface ReferenceReading { id: string; date: string; time: string; bodyFatPct: number; device: string }

  getSettings(): Promise<Settings | null>; saveSettings(s: Settings): Promise<void>;
  saveSession(s: Session): Promise<void>; getSession(id: string): Promise<Session | null>;
  listSessions(): Promise<Session[]>;              // ordem: date desc, depois createdAt desc
  deleteSession(id: string): Promise<void>;        // apaga também os blobs das fotos
  savePhotoBlob(id: string, blob: Blob): Promise<void>; getPhotoBlob(id: string): Promise<Blob | null>;
  saveReference(r: ReferenceReading): Promise<void>; listReferences(): Promise<ReferenceReading[]>;
  requestPersistence(): Promise<boolean>;
  // backup.ts
  exportBackup(): Promise<Blob>;                   // ZIP: data.json { version:1, settings, sessions, references } + photos/<id>.jpg
  importBackup(zip: Blob): Promise<{ sessions: number; photos: number }>; // mescla por id; settings do arquivo substituem
  ```
  Banco `composicao-corporal`, versão 1, stores `settings` (chave fixa `'main'`), `sessions`, `photos`, `references`.

- [ ] **Step 1:** `npm i idb fflate`; `npm i -D fake-indexeddb`. Testes importam `fake-indexeddb/auto`.
- [ ] **Step 2: Testes que falham**
  - Salvar e ler settings, sessão e referência → iguais ao salvo.
  - `listSessions` ordena por data desc.
  - `deleteSession` remove a sessão e `getPhotoBlob` das suas fotos → `null`.
  - Round-trip: popular 2 sessões com 3 fotos, `exportBackup`, limpar o banco, `importBackup` → mesmas sessões, settings, referências e bytes das fotos idênticos.
  - `importBackup` de ZIP sem `data.json` → lança erro com mensagem em português.
- [ ] **Step 3:** FAIL. **Step 4:** implementar. **Step 5:** PASS.
- [ ] **Step 6:** Commit `feat: armazenamento local e backup`.

---

### Task 8: EXIF das fotos importadas

**Files:** Create `src/importer/exif.ts`; Test `tests/importer/exif.test.ts`.

**Interfaces:**
- Consumes: `ExifInfo` (Task 7).
- Produces: `readExif(file: Blob): Promise<ExifInfo>` (via `exifr`; campos ausentes → `null`; `width/height` do EXIF ou, sem EXIF, 0); `exifChanged(ref: ExifInfo, cur: ExifInfo): boolean` — `true` se `model` difere, ou `focalLength` difere > 0,05 mm, ou `max(width,height)` difere > 2%. Campos `null` em qualquer lado não contam como mudança. A flag `exif_changed` é marcada nas fotos importadas quando `exifChanged` dá `true`; a primeira importação define `Settings.referenceExif`.

- [ ] **Step 1:** `npm i exifr`. **Step 2:** Testes de `exifChanged` (mesmo → false; focal 6.3 vs 2.2 → true; 4000 vs 3000 px → true; `null` → false) e de `readExif` com um JPEG mínimo sem EXIF gerado no teste → `model:null`. **Step 3:** FAIL. **Step 4:** implementar. **Step 5:** PASS.
- [ ] **Step 6:** Commit `feat: leitura e comparação de EXIF`.

---

### Task 9: Guia de captura ao vivo

**Files:** Create `src/capture/guide.ts`, `src/capture/camera.ts`, `src/capture/orientation.ts`, `src/capture/voice.ts`; Test `tests/capture/guide.test.ts`.

**Interfaces:**
- Consumes: `Landmarks`, `Quad`, `View` (Task 1); `LM`, `bodyAxis` (Task 3); `quadSidesPx` (Task 4).
- Produces:
  ```ts
  export type GuideIssue = 'no_person' | 'not_full_body' | 'a4_missing' | 'too_close' | 'too_far'
    | 'phone_tilted' | 'shoulders_tilted' | 'arms_down' | 'not_profile' | 'not_facing';
  export interface FrameState { view: View; landmarks: Landmarks | null; a4: Quad | null;
    frameW: number; frameH: number; tiltDeg: number | null; referenceA4LongPx: number | null; travel: boolean }
  export function evaluateFrame(s: FrameState): GuideIssue[];   // vazio = pronto
  export const ISSUE_TEXT: Record<GuideIssue, string>;          // frases curtas em PT-BR para tela e voz
  export class ReadyTimer { constructor(holdMs = 1500); update(ready: boolean, nowMs: number): boolean } // true quando pronto há holdMs contínuos
  // camera.ts
  startCamera(video: HTMLVideoElement): Promise<{ stop(): void; takePhoto(): Promise<Blob> }>; // facingMode 'environment', ideal 3000×4000; ImageCapture.takePhoto() se disponível, senão canvas
  // orientation.ts
  watchTilt(cb: (deg: number | null) => void): () => void; // desvio da vertical em graus a partir de DeviceOrientation (beta/gamma); pede permissão se exigido
  // voice.ts
  say(text: string): void; beep(): void;                    // speechSynthesis pt-BR; WebAudio 880 Hz 120 ms
  ```
Regras de `evaluateFrame` (a ordem do array = prioridade de exibição): `no_person` se `landmarks` nulo; `not_full_body` se nariz ou algum tornozelo com `visibility < 0.5` ou fora do quadro; `phone_tilted` se `tiltDeg > 2`; `a4_missing`; `too_close`/`too_far` se `longPx` fora de ±3% (±15% em `travel`) da referência (sem referência: não checa); `front`/`back`: `shoulders_tilted` (> 3°), `arms_down` (algum pulso com `|wrist.x − cx| < 0,6·larguraOmbros`, onde `larguraOmbros = |shoulderL.x − shoulderR.x|`; só para `front`), `not_facing` se `|shoulderL.x − shoulderR.x| < 0,5·(shoulderY − mouthY)`; `side`: `not_profile` se `|shoulderL.x − shoulderR.x| / (shoulderY − mouthY) > 0,6`.

- [ ] **Step 1: Testes que falham** de `evaluateFrame` cobrindo cada issue isolada com landmarks sintéticos, o caso "tudo ok" → `[]`, e `ReadyTimer` (pronto aos 0, 1000 → false; 1600 → true; interrupção zera).
- [ ] **Step 2:** FAIL. **Step 3:** implementar `guide.ts` e os três módulos de dispositivo. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: guia de captura ao vivo`.

---

### Task 10: Telas

**Files:** Create `src/ui/dom.ts`, `src/ui/setup.ts`, `src/ui/home.ts`, `src/ui/session-new.ts`, `src/ui/capture.ts`, `src/ui/result.ts`, `src/ui/reference.ts`, `src/ui/overlay.ts`, `src/styles.css`; Modify `src/main.ts`.

**Interfaces:**
- Consumes: tudo das Tasks 3–9.
- Produces: rotas por hash: `#/setup`, `#/` (home), `#/new`, `#/capture/:sessionId/:view`, `#/result/:sessionId`, `#/reference`. `drawOverlay(canvas, bitmap, measure: PhotoMeasure, a4: Quad | null)` desenha máscara translúcida, A4 e linhas dos níveis com rótulos em cm.

Comportamento por tela:
- **setup**: sexo, altura (cm), nascimento; distâncias do setup (padrões das Global Constraints, editáveis, com dica "em folhas A4"); checklist do protocolo (setup, condição física, poses, configurações da câmera S24 do design) como texto colapsável. Sem settings salvos, `main.ts` redireciona para cá. Chama `requestPersistence()` ao salvar.
- **home**: botão "Nova sessão"; lista de sessões (data, tipo, % bruto ou motivo de falha, ícone de alerta); "Registrar bioimpedância"; "Exportar backup" (usa `navigator.share` com arquivo quando disponível, senão download) e "Importar backup". Sessões `test` do mesmo dia mostram "variação: X pontos" = máx − mín de `bodyFatRaw` (meta ≤ 0,7, em verde/vermelho).
- **new**: data (padrão hoje), tipo (normal/viagem/teste); para cada vista (frente, perfil, costas): "Capturar" ou "Importar" (input file `accept="image/jpeg,image/*"` múltiplo, até 3).
- **capture**: vídeo em tela cheia com contorno da pose; a cada frame `analyzeVideoFrame`, a cada 500 ms `detectA4` num frame reduzido; `evaluateFrame` → maior issue em texto grande + `say()` (no máximo a cada 3 s, só quando muda); `ReadyTimer` pronto → `say('Parado')`, contagem 3-2-1 com `beep`, 3 fotos com 700 ms de intervalo; guarda `phoneTiltDeg` no momento do disparo. Vista `back`: apenas checagens de quadro inteiro e nível.
- **Processamento** (ao concluir as vistas): para cada foto `normalizePhoto` → `analyzeImage` → `detectA4` → `measurePhoto`; foto com `a4_missing` abre ajuste manual (tocar 4 cantos sobre a imagem; salva `a4Manual: true` e remede). A primeira sessão `normal` válida define `referenceA4LongPx` (mediana das fotos de frente). Depois `measureSession` com as 3 últimas sessões válidas como `previous`.
- **result**: overlay por foto (válida/descartada com motivos em português), valores (larguras, profundidades, circunferências, % bruto), alertas da sessão; botões "Aceitar", "Aceitar mesmo com alertas", "Refazer vista", "Excluir foto". Se `!waistRatioConfirmed` e sexo M: slider move a linha da cintura até o umbigo na foto de frente → salva `waistRatio` e reprocessa. Ao aceitar: lembrete de backup.
- **reference**: data, hora, % gordura, aparelho → `saveReference`; texto com as condições do exame (do design).

- [ ] **Step 1:** Implementar `dom.ts` (helpers `h()`, `navigate()`), `main.ts` (roteador) e `setup`/`home`. `npm run dev` e conferir no navegador do PC (modo dispositivo móvel do DevTools): salvar settings, voltar à home.
- [ ] **Step 2:** Implementar `session-new`, importação e processamento + `result` + `overlay` + ajuste manual da A4. Verificar com 2 fotos de teste (frente e perfil de banco de imagens): overlay aparece, valores numéricos, sessão salva na lista.
- [ ] **Step 3:** Implementar `capture`. Verificar no PC com webcam que issues e voz aparecem e que o disparo acontece após 1,5 s pronto (pose real dispensável: conferir `no_person`/`not_full_body`).
- [ ] **Step 4:** Implementar `reference` e o resumo de variação de sessões `test`.
- [ ] **Step 5:** `npm test` (tudo passa) e `npm run build` sem erros.
- [ ] **Step 6:** Commit `feat: telas do app`.

---

### Task 11: PWA, offline e publicação

**Files:** Modify `vite.config.ts`, `index.html`, `package.json`; Create `public/icons/icon-192.png`, `public/icons/icon-512.png`, `.github/workflows/deploy.yml`.

- [ ] **Step 1:** `npm i -D vite-plugin-pwa`. Configurar: `base: '/composicao-corporal/'`; manifest (`name: 'Composição Corporal'`, `short_name: 'Gordura %'`, `display: 'standalone'`, `orientation: 'portrait'`, `lang: 'pt-BR'`, ícones); Workbox `globPatterns` incluindo `**/*.{js,css,html,png,wasm,task}` e `maximumFileSizeToCacheInBytes: 40 * 1024 * 1024`; `registerType: 'autoUpdate'`. Ícones simples gerados por script (canvas → PNG) ou desenhados em SVG e convertidos.
- [ ] **Step 2:** `npm run build && npx vite preview` → no Chrome do PC, DevTools > Application: manifest válido, service worker ativo, e com "Offline" marcado a página recarrega e `initVision()` funciona.
- [ ] **Step 3:** Workflow `deploy.yml`: em push na `main`, `actions/setup-node@v4` (Node 22), `npm ci`, `npm run models`, `npm test`, `npm run build`, `actions/upload-pages-artifact@v3` com `dist`, `actions/deploy-pages@v4`.
- [ ] **Step 4:** Commit `feat: PWA offline e deploy no GitHub Pages`.
- [ ] **Step 5:** `gh repo create diegogiglio82-png/composicao-corporal --public --source . --push`; ativar Pages com origem GitHub Actions (`gh api -X POST repos/diegogiglio82-png/composicao-corporal/pages -f build_type=workflow`). Aguardar o workflow (`gh run watch`) → sucesso.
- [ ] **Step 6:** Abrir `https://diegogiglio82-png.github.io/composicao-corporal/` → app carrega; `get_page_text` mostra a tela de configuração.

---

### Task 12: Validação no celular (com o usuário)

Não há código; é o critério de aceite da Fase 1.

- [ ] **Step 1:** Usuário abre a URL no Chrome do S24, instala ("Adicionar à tela inicial"), preenche a configuração e monta o setup.
- [ ] **Step 2:** Primeira sessão `normal`: confirma a linha da cintura no umbigo; confere visualmente o overlay.
- [ ] **Step 3:** Teste de repetibilidade: 3 sessões `test` no mesmo dia, saindo e voltando à marca. Critério: variação ≤ **0,7 ponto** exibida na home. Se falhar, o usuário exporta o backup e o Claude analisa as medidas por nível para ajustar algoritmo ou protocolo antes do dia 25.
- [ ] **Step 4:** Uma sessão `travel` em outro cômodo no mesmo dia; registrar a diferença para a média das sessões `test`.
- [ ] **Step 5:** Usuário exporta um backup e confirma que o arquivo abre/importa.
