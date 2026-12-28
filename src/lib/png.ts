/**
 * PNG character-card chunk reader/writer.
 * SillyTavern stores cards as base64-encoded JSON in a `tEXt` chunk whose keyword is
 * `chara` (V1/V2) or `ccv3` (V3). Some tools write `zTXt`/`iTXt`; both are handled here.
 */

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CARD_KEYWORDS = ['chara', 'ccv3'];

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && PNG_SIG.every((b, i) => bytes[i] === b);
}

function latin1(bytes: Uint8Array): string {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
  return s;
}

export function base64ToUtf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return btoa(latin1(bytes));
}

async function inflateZlib(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('Compressed PNG text chunks are not supported here');
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function findZero(bytes: Uint8Array, from: number, end: number): number {
  for (let i = from; i < end; i++) if (bytes[i] === 0) return i;
  return -1;
}

/** Returns every textual chunk keyword -> decoded text. */
export async function readTextChunks(bytes: Uint8Array): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 8;
  while (o + 12 <= bytes.length) {
    const len = dv.getUint32(o);
    const type = latin1(bytes.subarray(o + 4, o + 8));
    const start = o + 8;
    const end = start + len;
    if (end + 4 > bytes.length) break;
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const z = findZero(bytes, start, end);
      if (z > start) {
        const keyword = latin1(bytes.subarray(start, z));
        try {
          if (type === 'tEXt') {
            out[keyword] = latin1(bytes.subarray(z + 1, end));
          } else if (type === 'zTXt') {
            out[keyword] = latin1(await inflateZlib(bytes.subarray(z + 2, end)));
          } else {
            const compressed = bytes[z + 1] === 1;
            const langEnd = findZero(bytes, z + 3, end);
            const transEnd = findZero(bytes, langEnd + 1, end);
            if (langEnd < 0 || transEnd < 0) throw new Error('Malformed iTXt chunk');
            const data = bytes.subarray(transEnd + 1, end);
            out[keyword] = compressed ? latin1(await inflateZlib(data)) : new TextDecoder().decode(data);
          }
        } catch {
          /* ignore malformed text chunk, keep scanning */
        }
      }
    }
    if (type === 'IEND') break;
    o = end + 4;
  }
  return out;
}

export interface PngCardData {
  json: unknown;
  keyword: string;
}

function tryParse(raw: string): unknown | undefined {
  const attempts = [() => base64ToUtf8(raw), () => raw];
  for (const attempt of attempts) {
    try {
      const text = attempt().trim();
      if (!text.startsWith('{') && !text.startsWith('[')) continue;
      return JSON.parse(text);
    } catch {
      /* next */
    }
  }
  return undefined;
}

/** Extracts the SillyTavern card JSON from a PNG. Prefers `ccv3`, then `chara`. */
export async function extractPngCard(bytes: Uint8Array): Promise<PngCardData | null> {
  if (!isPng(bytes)) return null;
  const texts = await readTextChunks(bytes);
  for (const keyword of ['ccv3', 'chara']) {
    const raw = texts[keyword];
    if (!raw) continue;
    const json = tryParse(raw);
    if (json && typeof json === 'object') return { json, keyword };
  }
  return null;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  dv.setUint32(8 + data.length, crc);
  return out;
}

/**
 * Returns a copy of `png` with the card JSON embedded as a `tEXt` chunk (replacing any existing
 * card chunks), inserted right after IHDR so SillyTavern and other tools find it quickly.
 */
export function embedCardPng(png: Uint8Array, card: unknown, keyword: 'chara' | 'ccv3' = 'chara'): Uint8Array {
  if (!isPng(png)) throw new Error('Not a PNG file');
  const text = JSON.stringify(card);
  const payload = new TextEncoder().encode(`${keyword}\u0000${utf8ToBase64(text)}`);
  const textChunk = buildChunk('tEXt', payload);

  const parts: Uint8Array[] = [png.subarray(0, 8)];
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let o = 8;
  let inserted = false;
  while (o + 12 <= png.length) {
    const len = dv.getUint32(o);
    const type = latin1(png.subarray(o + 4, o + 8));
    const end = o + 12 + len;
    if (end > png.length) break;
    let drop = false;
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const start = o + 8;
      const z = findZero(png, start, start + len);
      if (z > start) {
        const kw = latin1(png.subarray(start, z));
        drop = CARD_KEYWORDS.includes(kw);
      }
    }
    if (!drop) parts.push(png.subarray(o, end));
    if (type === 'IHDR' && !inserted) {
      parts.push(textChunk);
      inserted = true;
    }
    o = end;
    if (type === 'IEND') break;
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
