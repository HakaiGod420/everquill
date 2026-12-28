#!/usr/bin/env node
// Everquill server — zero dependencies. Serves ./dist with SPA fallback and compression, and keeps the
// library (settings + API keys, cards, chats) in ./data as plain JSON files so every device that opens
// this address sees the same characters, chats and settings (like SillyTavern's server-side data).
// Usage: node server.mjs [port]        (env: PORT, HOST, EVERQUILL_DATA)
// Works the same on a PC and inside Termux on Android.
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { createBrotliCompress, createGzip } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, process.env.ROOT || 'dist');
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = resolve(process.env.EVERQUILL_DATA || join(here, 'data'));
const COLLECTIONS = ['settings', 'cards', 'chats'];
const MAX_BODY = 64 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

const COMPRESSIBLE = /^(text\/|application\/(json|manifest\+json|javascript)|image\/svg\+xml)/;

if (!existsSync(join(ROOT, 'index.html'))) {
  console.error(`No build found at ${ROOT}. Run "npm run build" first.`);
  process.exit(1);
}

function safeJoin(base, target) {
  const p = normalize(join(base, target));
  if (p !== base && !p.startsWith(base + sep)) return null;
  return p;
}

function fileFor(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const rel = decoded === '/' ? '/index.html' : decoded;
  let file = safeJoin(ROOT, rel);
  if (!file) return null;
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file) || !statSync(file).isFile()) {
    // SPA fallback only for extension-less routes
    if (extname(rel)) return null;
    file = join(ROOT, 'index.html');
  }
  return file;
}

/* ------------------------------------------------------------------ */
/* project data store — data/settings.json, data/cards.json, data/chats.json */
/* ------------------------------------------------------------------ */

function ensureDataDir() {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    /* handled when writing */
  }
}

function dataFile(name) {
  return join(DATA_DIR, `${name}.json`);
}

function collectionStamp(name) {
  try {
    return Math.round(statSync(dataFile(name)).mtimeMs);
  } catch {
    return 0;
  }
}

function readCollection(name) {
  try {
    return JSON.parse(readFileSync(dataFile(name), 'utf8'));
  } catch {
    return null;
  }
}

/** Atomic write: temp file + rename, so a crash mid-write never leaves a half-written collection. */
function writeCollection(name, value) {
  ensureDataDir();
  const file = dataFile(name);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, file);
  return collectionStamp(name);
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolvePromise, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolvePromise(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function stamps() {
  return Object.fromEntries(COLLECTIONS.map((c) => [c, collectionStamp(c)]));
}

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const sub = parts[1] ?? '';
  const name = parts[2];

  if (req.method === 'GET' && sub === 'health') {
    ensureDataDir();
    return sendJson(res, 200, {
      ok: true,
      app: 'everquill',
      api: 1,
      storage: 'files',
      has: Object.fromEntries(COLLECTIONS.map((c) => [c, existsSync(dataFile(c))])),
    });
  }

  if (req.method === 'GET' && sub === 'meta') {
    return sendJson(res, 200, { updatedAt: stamps() });
  }

  if (req.method === 'GET' && sub === 'data') {
    if (name) {
      if (!COLLECTIONS.includes(name)) return sendJson(res, 404, { error: 'Unknown collection' });
      return sendJson(res, 200, { value: readCollection(name), updatedAt: collectionStamp(name) });
    }
    const out = { updatedAt: stamps() };
    for (const c of COLLECTIONS) out[c] = readCollection(c);
    return sendJson(res, 200, out);
  }

  if (req.method === 'PUT' && sub === 'data' && name) {
    if (!COLLECTIONS.includes(name)) return sendJson(res, 404, { error: 'Unknown collection' });
    try {
      const text = await readBody(req);
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON' });
      }
      const isPlainObject = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
      if (name === 'settings' ? !isPlainObject : !Array.isArray(parsed)) {
        return sendJson(res, 400, { error: `Expected ${name === 'settings' ? 'an object' : 'an array'} for ${name}` });
      }
      const updatedAt = writeCollection(name, parsed);
      return sendJson(res, 200, { ok: true, updatedAt });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: String(err.message || err) });
    }
  }

  return sendJson(res, 404, { error: 'Unknown API route' });
}

/* ------------------------------------------------------------------ */

const server = createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    if (req.method === 'PUT') {
      // log writes so we can tell which device saved (kept in memory/console only, no data files)
      console.log(`${new Date().toISOString()} PUT ${url.pathname} from ${req.socket.remoteAddress} ua=${String(req.headers['user-agent'] || '').slice(0, 60)}`);
    }
    handleApi(req, res, url).catch((err) => {
      if (!res.headersSent) sendJson(res, 500, { error: String(err?.message || err) });
      else res.destroy();
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end('Method Not Allowed');
    return;
  }
  const file = fileFor(url.pathname);
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  const stat = statSync(file);
  const ext = extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const isHtml = ext === '.html';
  const headers = {
    'Content-Type': type,
    'Cache-Control':
      isHtml || file.endsWith('sw.js')
        ? 'no-cache'
        : file.includes(`${sep}assets${sep}`)
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    Vary: 'Accept-Encoding',
  };

  const accept = String(req.headers['accept-encoding'] || '');
  let encoding = null;
  if (COMPRESSIBLE.test(type) && stat.size > 1024) {
    if (accept.includes('br')) encoding = 'br';
    else if (accept.includes('gzip')) encoding = 'gzip';
  }
  if (encoding) headers['Content-Encoding'] = encoding;
  else headers['Content-Length'] = stat.size;

  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on('error', () => {
    res.destroy();
  });
  if (encoding === 'br') stream.pipe(createBrotliCompress()).pipe(res);
  else if (encoding === 'gzip') stream.pipe(createGzip()).pipe(res);
  else stream.pipe(res);
});

ensureDataDir();

server.listen(PORT, HOST, () => {
  const nets = networkInterfaces();
  const lan = [];
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) lan.push(net.address);
    }
  }
  console.log(`\n  Everquill is running`);
  console.log(`  Local:   http://127.0.0.1:${PORT}/`);
  for (const ip of lan) console.log(`  Network: http://${ip}:${PORT}/`);
  console.log(`  Data:    ${DATA_DIR}  (settings, cards, chats — shared by every device)`);
  console.log('\n  Press Ctrl+C to stop.\n');
});
