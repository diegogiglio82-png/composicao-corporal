// Gera public/icons/icon-192.png e icon-512.png (quadrado teal + silhueta branca).
// Sem dependências: PNG codificado à mão com node:zlib.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const outDir = fileURLToPath(new URL('../public/icons/', import.meta.url));
const TEAL = [13, 148, 136];
const WHITE = [255, 255, 255];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

// Silhueta em coordenadas 0..1, dentro da zona segura de ícones maskable (centro ~60%).
function inSilhouette(x, y) {
  const head = (x - 0.5) ** 2 + (y - 0.32) ** 2 <= 0.075 ** 2;
  const torso = Math.abs(x - 0.5) <= 0.12 && y >= 0.42 && y <= 0.7;
  const shoulders = Math.abs(x - 0.5) <= 0.19 && y >= 0.42 && y <= 0.5;
  const legs = (Math.abs(x - 0.44) <= 0.045 || Math.abs(x - 0.56) <= 0.045) && y > 0.7 && y <= 0.82;
  return head || torso || shoulders || legs;
}

function makePng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const ss = 3; // supersampling para bordas suaves
  for (let py = 0; py < size; py++) {
    const row = py * (size * 4 + 1);
    raw[row] = 0;
    for (let px = 0; px < size; px++) {
      let hits = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++)
          if (inSilhouette((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size)) hits++;
      const a = hits / (ss * ss);
      const o = row + 1 + px * 4;
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(TEAL[i] * (1 - a) + WHITE[i] * a);
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(outDir, { recursive: true });
for (const size of [192, 512]) {
  writeFileSync(`${outDir}icon-${size}.png`, makePng(size));
  console.log(`icon-${size}.png`);
}
