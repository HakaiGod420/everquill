import type { Chat, Character, Settings } from '../types';
import { errorMessage } from './util';
import { DEFAULT_SETTINGS } from './presets';
import { useLibrary } from '../store/library';
import { mergePersistedSettings, settingsData, useSettings } from '../store/settings';
import { useUi } from '../store/ui';

/**
 * Server-side storage sync (the "project data folder" mode).
 *
 * When Everquill is served by its bundled server.mjs, the library lives on the host in ./data as plain
 * JSON (settings incl. API keys, cards, chats) — just like SillyTavern's data folder — so every device
 * that opens the same address sees the same characters, chats and settings. The browser keeps its
 * IndexedDB/localStorage copy as a cache: writes are pushed shortly after they happen, and changes made
 * on another device are pulled on focus and every few seconds. If there is no /api (static hosting,
 * a plain `vite preview`, opening from another host that only serves files), everything falls back to
 * this browser only and nothing here runs.
 */

type Collection = 'settings' | 'cards' | 'chats';

const COLLECTIONS: Collection[] = ['settings', 'cards', 'chats'];
const PUSH_DELAY = 700;
const POLL_MS = 6000;

let started = false;
let applying = false;
let stamps: Record<Collection, number> = { settings: 0, cards: 0, chats: 0 };
const timers: Partial<Record<Collection, ReturnType<typeof setTimeout>>> = {};
const pushing: Partial<Record<Collection, boolean>> = {};
let pollTimer: ReturnType<typeof setInterval> | null = null;

/** Settings fields that are persisted — reference-compared to decide when to push. */
const SETTINGS_KEYS: (keyof Settings)[] = [
  'connections',
  'activeConnectionId',
  'taskRoutes',
  'stream',
  'contextTokens',
  'generation',
  'reasoningEffort',
  'thinkingBudget',
  'maxWords',
  'minWords',
  'dialogueShare',
  'userName',
  'userDescription',
  'userAvatar',
  'presetId',
  'presets',
  'worlds',
  'activeWorldIds',
  'extensions',
  'enterToSend',
  'autoScroll',
  'theme',
];

function snapshot(s: Settings): unknown[] {
  return SETTINGS_KEYS.map((k) => s[k]);
}

function snapshotChanged(a: unknown[], b: unknown[]): boolean {
  return a.length !== b.length || a.some((v, i) => v !== b[i]);
}

function setStatus(patch: Partial<ReturnType<typeof useUi.getState>['storage']>) {
  useUi.getState().setStorage(patch);
}

let prevSettings = snapshot(useSettings.getState());
let prevCards: Character[] = useLibrary.getState().cards;
let prevChats: Chat[] = useLibrary.getState().chats;

/** Re-reads the current stores so state changes made during init never look like user edits to push. */
function resetPrev() {
  prevSettings = snapshot(useSettings.getState());
  prevCards = useLibrary.getState().cards;
  prevChats = useLibrary.getState().chats;
}

async function pushCollection(name: Collection): Promise<boolean> {
  if (applying) return false;
  const lib = useLibrary.getState();
  const payload: unknown =
    name === 'settings' ? settingsData(useSettings.getState()) : name === 'cards' ? lib.cards : lib.chats;
  pushing[name] = true;
  setStatus({ state: 'busy' });
  try {
    const res = await fetch(`/api/data/${name}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`server answered ${res.status}`);
    const out = (await res.json()) as { updatedAt?: number };
    if (typeof out.updatedAt === 'number') stamps[name] = out.updatedAt;
    setStatus({ state: 'idle', lastSyncAt: Date.now(), message: undefined });
    return true;
  } catch (err) {
    setStatus({ state: 'error', message: `Could not save to the server: ${errorMessage(err)}` });
    return false;
  } finally {
    pushing[name] = false;
  }
}

function schedulePush(name: Collection) {
  if (applying || useUi.getState().storage.mode !== 'server') return;
  const t = timers[name];
  if (t) clearTimeout(t);
  timers[name] = setTimeout(() => {
    timers[name] = undefined;
    void pushCollection(name);
  }, PUSH_DELAY);
}

/**
 * Normalises the GET /api/data payload. The bundled server answers { updatedAt, settings, cards, chats };
 * flat payloads (older builds / hand-written fixtures) put the settings fields at the top level. Reading
 * the nested shape as if it were settings reset every connection profile to the default on page load.
 */
export interface RemoteLibrary {
  settings: Partial<Settings> | null;
  cards: Character[] | null;
  chats: Chat[] | null;
  updatedAt?: Record<string, number>;
}

export function parseRemoteData(json: unknown): RemoteLibrary {
  const agg = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const nested = !!agg.settings && typeof agg.settings === 'object' && !Array.isArray(agg.settings);
  let settings: Partial<Settings> | null;
  if (nested) {
    settings = agg.settings as Partial<Settings>;
  } else if ('settings' in agg) {
    // server answered with the nested shape but has no settings file yet
    settings = null;
  } else {
    const { cards: _cards, chats: _chats, updatedAt: _updatedAt, ...rest } = agg;
    settings = Object.keys(rest).length > 0 ? (rest as Partial<Settings>) : null;
  }
  return {
    settings,
    cards: Array.isArray(agg.cards) ? (agg.cards as Character[]) : null,
    chats: Array.isArray(agg.chats) ? (agg.chats as Chat[]) : null,
    updatedAt: agg.updatedAt && typeof agg.updatedAt === 'object' ? (agg.updatedAt as Record<string, number>) : undefined,
  };
}

async function applySettingsRemote(remote: Partial<Settings> | null) {
  if (!remote) return;
  const merged = mergePersistedSettings(useSettings.getState(), remote as Partial<Settings>);
  useSettings.setState(merged);
  prevSettings = snapshot(useSettings.getState());
}

async function applyLibraryRemote(remote: { cards?: Character[] | null; chats?: Chat[] | null }) {
  const lib = useLibrary.getState();
  const cards = Array.isArray(remote.cards) ? remote.cards : lib.cards;
  const chats = Array.isArray(remote.chats) ? remote.chats : lib.chats;
  await lib.replaceAll(cards, chats);
  prevCards = useLibrary.getState().cards;
  prevChats = useLibrary.getState().chats;
}

function subscribe() {
  useSettings.subscribe((state) => {
    const cur = snapshot(state);
    if (snapshotChanged(cur, prevSettings)) {
      prevSettings = cur;
      schedulePush('settings');
    }
  });
  useLibrary.subscribe((state) => {
    if (applying) return;
    if (state.cards !== prevCards) {
      prevCards = state.cards;
      schedulePush('cards');
    }
    if (state.chats !== prevChats) {
      prevChats = state.chats;
      schedulePush('chats');
    }
  });
}

function anyBusy(): boolean {
  return (
    !!timers.settings ||
    !!timers.cards ||
    !!timers.chats ||
    !!pushing.settings ||
    !!pushing.cards ||
    !!pushing.chats
  );
}

/** Pulls whatever is newer on the server (never interrupts an active generation). */
async function pollOnce(force = false): Promise<void> {
  if (useUi.getState().storage.mode !== 'server' || applying) return;
  const lib = useLibrary.getState();
  if (!force && (lib.generating || lib.summarizing || lib.sparkBusy || anyBusy())) return;
  let meta: { updatedAt?: Record<string, number> } | null = null;
  try {
    const r = await fetch('/api/meta', { cache: 'no-store' });
    if (!r.ok) return;
    meta = (await r.json()) as { updatedAt?: Record<string, number> };
  } catch {
    return;
  }
  const u = meta?.updatedAt ?? {};
  const newer = COLLECTIONS.filter((c) => typeof u[c] === 'number' && u[c] > 0 && u[c] > (stamps[c] || 0));
  if (newer.length === 0) return;

  applying = true;
  setStatus({ state: 'busy' });
  try {
    for (const c of newer) {
      const r = await fetch(`/api/data/${c}`, { cache: 'no-store' });
      if (!r.ok) continue;
      const out = (await r.json()) as { value?: unknown; updatedAt?: number };
      if (c === 'settings') await applySettingsRemote((out.value as Partial<Settings>) ?? null);
      else if (c === 'cards') await applyLibraryRemote({ cards: (out.value as Character[]) ?? null });
      else await applyLibraryRemote({ chats: (out.value as Chat[]) ?? null });
      if (typeof out.updatedAt === 'number') stamps[c] = out.updatedAt;
    }
    setStatus({ state: 'idle', lastSyncAt: Date.now(), message: undefined });
  } catch (err) {
    setStatus({ state: 'error', message: `Sync failed: ${errorMessage(err)}` });
  } finally {
    applying = false;
  }
}

/**
 * Called once after the library has loaded from IndexedDB. Decides whether this deployment has server
 * storage, migrates this browser's library onto the server on first connect, otherwise pulls the
 * server's data and starts live sync.
 */
export async function initSync(): Promise<void> {
  if (started) return;
  started = true;

  let health: { ok?: boolean } | null = null;
  try {
    const r = await fetch('/api/health', { cache: 'no-store' });
    if (r.ok) health = (await r.json()) as { ok?: boolean };
  } catch {
    /* no server API — static hosting */
  }
  if (!health?.ok) {
    setStatus({ mode: 'local', state: 'idle', message: undefined });
    return;
  }

  setStatus({ mode: 'server', state: 'busy', message: undefined });

  let remote: RemoteLibrary | null = null;
  let remoteRead = false;
  try {
    const r = await fetch('/api/data', { cache: 'no-store' });
    if (r.ok) {
      remote = parseRemoteData(await r.json());
      remoteRead = true;
    }
  } catch {
    remoteRead = false;
  }
  if (!remoteRead) {
    // The server is there but its library could not be read: never push local (possibly empty) data over
    // it — keep working locally and retry the connection shortly.
    setStatus({ mode: 'server', state: 'error', message: 'Could not read the server library — retrying…' });
    setTimeout(() => {
      started = false;
      void initSync();
    }, 5000);
    return;
  }
  if (remote?.updatedAt) {
    stamps = {
      settings: remote.updatedAt.settings || 0,
      cards: remote.updatedAt.cards || 0,
      chats: remote.updatedAt.chats || 0,
    };
  }

  const lib = useLibrary.getState();
  const hasLocal = lib.cards.length > 0 || lib.chats.length > 0;
  const hasRemoteSettings = !!remote?.settings && Object.keys(remote.settings).length > 0;
  const hasRemote = !!(
    hasRemoteSettings ||
    (remote?.cards && remote.cards.length > 0) ||
    (remote?.chats && remote.chats.length > 0)
  );

  if (hasRemote) {
    // server is the source of truth — a new device gets the library without importing anything
    applying = true;
    try {
      if (remote?.settings) await applySettingsRemote(remote.settings);
      await applyLibraryRemote({ cards: remote?.cards ?? null, chats: remote?.chats ?? null });
    } finally {
      applying = false;
    }
    setStatus({ state: 'idle', lastSyncAt: Date.now(), message: undefined });
  } else if (hasLocal) {
    // first run against this server: move what this browser already has into the project data folder
    await pushCollection('settings');
    await pushCollection('cards');
    await pushCollection('chats');
    useUi
      .getState()
      .toast('Server storage connected — this library now lives in the project’s data/ folder.', 'ok');
  } else {
    setStatus({ state: 'idle', lastSyncAt: Date.now(), message: undefined });
  }

  resetPrev();
  subscribe();

  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void pollOnce();
  }, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void pollOnce();
  });
  window.addEventListener('focus', () => void pollOnce());
}

/** Manual "Sync now": pull anything newer from the server (works while idle). */
export async function pullNow(): Promise<void> {
  await pollOnce(true);
}

/** Overwrite the server with this device's current library + settings (Data tab button). */
export async function pushAllLocal(): Promise<void> {
  if (useUi.getState().storage.mode !== 'server') return;
  applying = true;
  try {
    await pushCollection('settings');
    await pushCollection('cards');
    await pushCollection('chats');
  } finally {
    applying = false;
  }
  useUi.getState().toast('Sent this device’s library, chats and settings to the server.', 'ok');
}

/** Empty the server library (used by "erase everything" in server mode) so the wipe sticks after reload. */
export async function wipeServer(): Promise<void> {
  if (useUi.getState().storage.mode !== 'server') return;
  const put = (name: Collection, value: unknown) =>
    fetch(`/api/data/${name}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    }).catch(() => undefined);
  await Promise.all([
    put('settings', settingsData(DEFAULT_SETTINGS)),
    put('cards', []),
    put('chats', []),
  ]);
  stamps = { settings: 0, cards: 0, chats: 0 };
}

/** Stops polling/pushing (used by tests and the "erase everything" flow). */
export function stopSync(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  for (const k of COLLECTIONS) {
    const t = timers[k];
    if (t) clearTimeout(t);
    timers[k] = undefined;
  }
  started = false;
}

// Small console/debug handle (used by the browser checks and handy when diagnosing sync).
if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__everquillSync = {
    pullOnce: () => pollOnce(true),
    pushAll: () => pushAllLocal(),
    stamps: () => ({ ...stamps }),
    status: () => useUi.getState().storage,
    init: () => initSync(),
  };
}
