// Empreinte visuelle d'une image (dHash 256 bits, via ffmpeg) : reconnaît le même visuel redimensionné ou recompressé.
import { spawn } from 'node:child_process';

function ffmpeg(input, args) {
  return new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-frames:v', '1', ...args, 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'], timeout: 30e3 });
    const out = [];
    p.stdout.on('data', (b) => out.push(b));
    p.on('error', () => resolve(null));
    p.on('close', () => resolve(out.length ? Buffer.concat(out) : null));
    p.stdin.on('error', () => {}); // ffmpeg ferme l'entrée dès qu'il a lu l'image
    p.stdin.end(input);
  });
}

/** JPEG tenant dans `size` pixels de large (et 2,5 fois plus en hauteur), jamais agrandi. null si l'image est illisible. */
export const shrink = (buffer, size) => ffmpeg(buffer, ['-vf', `scale='min(${size},iw)':'min(${Math.round(size * 2.5)},ih)':force_original_aspect_ratio=decrease`, '-q:v', '4', '-f', 'mjpeg']);

/** 64 caractères hexadécimaux, ou null si l'image est illisible ou presque unie (elle ressemblerait à toutes les autres). */
export async function imageHash(buffer) {
  const px = await ffmpeg(buffer, ['-vf', 'scale=17:16:flags=area,format=gray', '-f', 'rawvideo']);
  if (px?.length !== 17 * 16 || Math.max(...px) - Math.min(...px) < 25) return null;
  let bits = '';
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bits += px[y * 17 + x] > px[y * 17 + x + 1] ? '1' : '0';
  return bits.match(/.{4}/g).map((b) => parseInt(b, 2).toString(16)).join('');
}
export function sameImage(a, b, max = 24) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) for (let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); x; x &= x - 1) d++;
  return d <= max;
}
