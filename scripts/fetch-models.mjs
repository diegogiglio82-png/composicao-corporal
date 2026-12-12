import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const modelsDir = join(root, 'public', 'models');
const wasmDest = join(modelsDir, 'wasm');

mkdirSync(wasmDest, { recursive: true });
for (const f of readdirSync(wasmSrc)) cpSync(join(wasmSrc, f), join(wasmDest, f));
console.log(`wasm copiado para ${wasmDest}`);

const BASE = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker';
for (const variant of ['heavy', 'lite']) {
  const name = `pose_landmarker_${variant}.task`;
  const dest = join(modelsDir, name);
  if (existsSync(dest)) {
    console.log(`${name} já existe, pulando`);
    continue;
  }
  const url = `${BASE}/pose_landmarker_${variant}/float16/latest/${name}`;
  console.log(`baixando ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Falha ao baixar ${name}: HTTP ${res.status}`);
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}
