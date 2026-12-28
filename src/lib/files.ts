import type { Character, Chat, Settings } from '../types';
import { exportCardPngBytes, exportCardV2, parseCardFile } from './card';
import { embedCardPng, isPng } from './png';
import { errorMessage } from './util';

/** Reads one File (PNG card, JSON card, or JSON array of cards) into Characters. */
export async function readCardFile(file: File): Promise<Character[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0) throw new Error('The file is empty.');
  if (isPng(bytes)) {
    return parseCardFile({ name: file.name, bytes, dataUrl: toDataUrl(bytes, 'image/png') });
  }
  const text = new TextDecoder().decode(bytes);
  return parseCardFile({ name: file.name, text });
}

export async function importFiles(files: File[]): Promise<{ added: Character[]; errors: string[] }> {
  const added: Character[] = [];
  const errors: string[] = [];
  for (const file of files) {
    try {
      const chars = await readCardFile(file);
      added.push(...chars);
    } catch (err) {
      errors.push(`${file.name}: ${errorMessage(err)}`);
    }
  }
  return { added, errors };
}

function toDataUrl(bytes: Uint8Array, mime: string): string {
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  return `data:${mime};base64,${btoa(bin)}`;
}

/* ------------------------------------------------------------------ */
/* starter characters                                                  */
/* ------------------------------------------------------------------ */

export interface StarterResult {
  added: Character[];
  skipped: number;
  failed: string[];
}

/** Loads the bundled sample cards from /samples (PNG + JSON cards go through the same parser). */
export async function loadStarterCharacters(existingNames: string[]): Promise<StarterResult> {
  const base = import.meta.env.BASE_URL || '/';
  const res = await fetch(`${base}samples/index.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load the starter pack (HTTP ${res.status}).`);
  const files = (await res.json()) as string[];
  const have = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  const added: Character[] = [];
  const failed: string[] = [];
  let skipped = 0;

  for (const file of files) {
    try {
      const r = await fetch(`${base}samples/${encodeURIComponent(file)}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const bytes = new Uint8Array(await r.arrayBuffer());
      const chars = isPng(bytes)
        ? await parseCardFile({ name: file, bytes, dataUrl: toDataUrl(bytes, 'image/png') })
        : await parseCardFile({ name: file, text: new TextDecoder().decode(bytes) });
      for (const c of chars) {
        if (have.has(c.name.trim().toLowerCase())) {
          skipped++;
          continue;
        }
        have.add(c.name.trim().toLowerCase());
        c.source = 'builtin';
        c.tags = c.tags.includes('Starter') ? c.tags : [...c.tags, 'Starter'];
        added.push(c);
      }
    } catch (err) {
      failed.push(`${file}: ${errorMessage(err)}`);
    }
  }
  return { added, skipped, failed };
}

/* ------------------------------------------------------------------ */
/* character export                                                    */
/* ------------------------------------------------------------------ */

async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image failed to load'));
    img.src = src;
  });
}

/** Renders a square PNG avatar (gradient + initial, or the existing avatar art) at 512x512. */
async function renderAvatarPng(avatar: string | undefined, name: string): Promise<Uint8Array> {
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  const hash = [...name].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const hue = hash % 360;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, `hsl(${hue} 62% 34%)`);
  g.addColorStop(1, `hsl(${(hue + 64) % 360} 60% 20%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  let drew = false;
  if (avatar) {
    try {
      const img = await loadImage(avatar);
      const scale = Math.max(W / img.width, H / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
      drew = true;
    } catch {
      drew = false;
    }
  }
  if (!drew) {
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = '600 230px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((name.trim()[0] ?? '?').toUpperCase(), W / 2, H / 2 + 12);
  }
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode PNG'))), 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/* ------------------------------------------------------------------ */
/* profile picture                                                     */
/* ------------------------------------------------------------------ */

/**
 * Turns an uploaded image file into a small square data URL (256×256 JPEG) for the user's persona
 * avatar. Keeps localStorage small (settings are persisted there) and works for any source aspect ratio.
 */
export async function fileToAvatarDataUrl(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not an image. Pick a PNG, JPG or WebP.');
  if (file.size > 25 * 1024 * 1024) throw new Error('That picture is larger than 25 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available in this browser.');
    ctx.fillStyle = '#101018';
    ctx.fillRect(0, 0, size, size);
    // object-fit: cover — crop the longer side, anchored slightly toward the top (faces).
    const scale = Math.max(size / img.width, size / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const dy = img.height > img.width ? (size - dh) * 0.25 : (size - dh) / 2;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (size - dw) / 2, dy, dw, dh);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Always returns PNG bytes (V2 card embedded) — falls back to JSON only if the canvas fails. */
export async function exportCharacterPng(char: Character): Promise<Uint8Array> {
  if (char.avatar?.startsWith('data:image/png')) {
    try {
      return exportCardPngBytes(char);
    } catch {
      /* fall through to re-render */
    }
  }
  const png = await renderAvatarPng(char.avatar, char.name);
  return embedCardPng(png, exportCardV2(char), 'chara');
}

/* ------------------------------------------------------------------ */
/* full backup                                                         */
/* ------------------------------------------------------------------ */

export interface BackupFile {
  app: 'everquill';
  version: 1;
  exportedAt: string;
  settings: Settings;
  cards: Character[];
  chats: Chat[];
}

export function buildBackup(settings: Settings, cards: Character[], chats: Chat[]): BackupFile {
  return {
    app: 'everquill',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    cards,
    chats,
  };
}

export function parseBackup(text: string): BackupFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const b = json as Partial<BackupFile>;
  if (!b || b.app !== 'everquill' || !Array.isArray(b.cards) || !Array.isArray(b.chats)) {
    throw new Error('This is not an Everquill backup file.');
  }
  return {
    app: 'everquill',
    version: 1,
    exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : new Date().toISOString(),
    settings: (b.settings ?? {}) as Settings,
    cards: b.cards as Character[],
    chats: b.chats as Chat[],
  };
}
