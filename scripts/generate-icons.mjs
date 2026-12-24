import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const publicDir = path.resolve('public');
fs.mkdirSync(publicDir, { recursive: true });

// Minimal valid SVG icon in DevFocus Dark (#0b1326 surface, #2665fd accent, #dae2fd blueprint lines)
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="#0b1326"/>
  <rect x="64" y="64" width="384" height="384" rx="48" fill="#111c36" stroke="#475569" stroke-width="10"/>
  <path d="M128 160 H384 M128 256 H320 M128 352 H256" stroke="#dae2fd" stroke-width="18" stroke-linecap="round"/>
  <path d="M144 376 L368 152" stroke="#2665fd" stroke-width="22" stroke-linecap="round"/>
  <circle cx="144" cy="376" r="18" fill="#2665fd"/>
  <circle cx="368" cy="152" r="18" fill="#2665fd"/>
</svg>`;
fs.writeFileSync(path.join(publicDir, 'icon.svg'), svg);

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const margin = Math.round(size * 0.14);
  const stroke = Math.max(2, Math.round(size * 0.04));

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      let r = 11, g = 19, b = 38; // #0b1326

      const inFrame = x >= margin && x < size - margin && y >= margin && y < size - margin;
      const onBorder =
        inFrame &&
        (x < margin + stroke ||
          x >= size - margin - stroke ||
          y < margin + stroke ||
          y >= size - margin - stroke);

      // Diagonal ruler line in primary #2665fd
      const dx = x - (size - 1 - y);
      const onDiag = inFrame && Math.abs(dx) <= stroke * 1.1;

      if (onDiag) {
        r = 38; g = 101; b = 253; // #2665fd
      } else if (onBorder) {
        r = 71; g = 85; b = 105; // #475569
      } else if (inFrame) {
        r = 17; g = 28; b = 54; // #111c36
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const compressed = zlib.deflateSync(raw);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), createIconPng(180));
fs.writeFileSync(path.join(publicDir, 'pwa-192x192.png'), createIconPng(192));
fs.writeFileSync(path.join(publicDir, 'pwa-512x512.png'), createIconPng(512));
console.log('Generated PWA icons in public/');
