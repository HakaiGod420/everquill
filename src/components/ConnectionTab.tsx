import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Copy, Eye, EyeOff, KeyRound, Loader2, Plus, RotateCcw, Trash2, Zap } from 'lucide-react';
import type { Connection, ModelInfo } from '../types';
import { activeConnection, fetchModels, testConnection } from '../lib/llm';
import { OPENROUTER_URL, newConnection } from '../lib/presets';
import { cx, errorMessage, formatContext } from '../lib/util';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { Badge, Button, Field, IconButton, Segmented, inputCls, selectCls } from './ui';

/* ================================================================== */
/* Connection — multiple API connections + per-task model routing      */
/* ================================================================== */

const MODELS_KEY = 'everquill.models.v1';

function readModelCache(key: string): ModelInfo[] | null {
  try {
    const raw = localStorage.getItem(MODELS_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw) as { key?: string; models?: ModelInfo[] };
    if (j.key === key && Array.isArray(j.models)) return j.models;
  } catch {
    /* ignore */
  }
  return null;
}

function writeModelCache(key: string, models: ModelInfo[]): void {
  try {
    localStorage.setItem(MODELS_KEY, JSON.stringify({ key, at: Date.now(), models }));
  } catch {
    /* ignore */
  }
}

/** Route label such as "OpenRouter main · openai/gpt-4o-mini". */
export function ConnectionTab() {
  const s = useSettings();
  const toast = useUi((st) => st.toast);
  const active = activeConnection(s);
  // The editor edits `editId`; "used for chat" is separate, so adding or tweaking a connection never
  // silently switches your roleplay model.
  const [editId, setEditId] = useState<string>(() => active.id);
  const conn = s.connections.find((c) => c.id === editId) ?? active;
  const connId = conn.id;
  const isChatConn = connId === s.activeConnectionId;

  const patch = (p: Partial<Connection>) => s.updateConnection(connId, p);

  useEffect(() => {
    if (!s.connections.some((c) => c.id === editId)) setEditId(active.id);
  }, [s.connections, editId, active.id]);

  const modelKey = `${conn.id}|${conn.provider}|${conn.baseUrl}|${conn.apiKey.slice(-4)}`;
  const [models, setModels] = useState<ModelInfo[]>(() => readModelCache(modelKey) ?? []);
  const [loading, setLoading] = useState(false);
  const [modelErr, setModelErr] = useState<string | null>(null);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [test, setTest] = useState<{ state: 'idle' | 'busy' | 'ok' | 'fail'; msg?: string }>({ state: 'idle' });

  useEffect(() => {
    setModels(readModelCache(modelKey) ?? []);
    setModelErr(null);
    setTest({ state: 'idle' });
    setBrowseOpen(false);
    setShowKey(false);
    setConfirmDelete(false);
  }, [modelKey]);

  const refreshModels = async () => {
    if (loading) return;
    if (conn.provider === 'custom' && !conn.baseUrl.trim()) {
      setModelErr('Enter the base URL first.');
      return;
    }
    setLoading(true);
    setModelErr(null);
    try {
      const list = await fetchModels(useSettings.getState(), { connectionId: connId });
      setModels(list);
      writeModelCache(modelKey, list);
      if (list.length === 0) setModelErr('The server returned an empty model list.');
    } catch (err) {
      setModelErr(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const seen = new Set<string>();
    return models
      .filter((m) => {
        if (seen.has(m.id)) return false;
        seen.add(m.id);
        return !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [models, query]);

  const toggleBrowse = () => {
    const next = !browseOpen;
    setBrowseOpen(next);
    if (next && models.length === 0) void refreshModels();
  };

  const runTest = async () => {
    setTest({ state: 'busy' });
    const res = await testConnection(useSettings.getState(), { connectionId: connId });
    setTest({ state: res.ok ? 'ok' : 'fail', msg: res.message });
  };

  /* ---------------- connection list actions ---------------- */

  const addConnection = () => {
    const c = newConnection({ name: `Connection ${s.connections.length + 1}` });
    s.update({ connections: [...s.connections, c] });
    setEditId(c.id);
    setAdvancedOpen(false);
  };

  const duplicateConnection = () => {
    const copy = newConnection({ ...conn, id: newConnection().id, name: `${conn.name} (copy)` });
    s.update({ connections: [...s.connections, copy] });
    setEditId(copy.id);
  };

  const removeConnection = () => {
    if (s.connections.length <= 1) return;
    const name = conn.name;
    const remaining = s.connections.filter((c) => c.id !== connId);
    s.deleteConnection(connId);
    setEditId(remaining.some((c) => c.id === s.activeConnectionId) ? s.activeConnectionId : remaining[0].id);
    setConfirmDelete(false);
    toast(`Connection “${name}” deleted.`, 'info');
  };

  return (
    <div className="space-y-5">
      {/* ---------------- connections ---------------- */}
      <div className="space-y-3">
        <div>
          <div className="text-xs font-medium tracking-wide text-zinc-300">Connections</div>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
            Keep as many as you like — several OpenRouter keys, a local server, a proxy. They all share your cards,
            chats and presets. Pick one here to edit it; the one marked for chat is used for roleplay. Extensions can
            use their own connection from their settings.
          </p>
        </div>

        <div className="relative">
          <select
            aria-label="Connection to edit"
            className={`${selectCls} pr-9`}
            value={connId}
            onChange={(e) => setEditId(e.target.value)}
          >
            {s.connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id === s.activeConnectionId ? '● ' : ''}
                {c.name} — {c.model || 'no model'}
              </option>
            ))}
          </select>
          <ChevronDown size={16} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400" />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="soft" size="sm" onClick={addConnection}>
            <Plus size={14} /> New connection
          </Button>
          <Button variant="soft" size="sm" onClick={duplicateConnection}>
            <Copy size={14} /> Duplicate
          </Button>
          {s.connections.length > 1 &&
            (confirmDelete ? (
              <span className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200">
                Delete “{conn.name}”?
                <button type="button" onClick={removeConnection} className="rounded px-1.5 py-0.5 font-medium hover:bg-rose-500/30">
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded px-1.5 py-0.5 hover:bg-white/10"
                >
                  No
                </button>
              </span>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} title="Delete this connection">
                <Trash2 size={14} /> Delete
              </Button>
            ))}
        </div>
      </div>

      {/* ---------------- editor for the selected connection ---------------- */}
      <div className="space-y-5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium tracking-wide text-zinc-300">Editing</span>
          {isChatConn ? (
            <Badge className="border-emerald-400/30 bg-emerald-400/10 text-emerald-300">Used for chat & roleplay</Badge>
          ) : (
            <Button variant="soft" size="sm" onClick={() => s.setActiveConnection(connId)}>
              <Check size={14} /> Use for chat & roleplay
            </Button>
          )}
        </div>

        <Field label="Connection name" hint="Shown in the list above and in each extension’s route settings.">
          <input
            aria-label="Connection name"
            className={inputCls}
            value={conn.name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder="e.g. OpenRouter main, OpenRouter cheap, Ollama"
          />
        </Field>

        <div>
          <div className="mb-1.5 text-xs font-medium tracking-wide text-zinc-300">Type</div>
          <Segmented
            value={conn.provider}
            onChange={(v) =>
              patch({
                provider: v,
                baseUrl: v === 'openrouter' ? conn.baseUrl || OPENROUTER_URL : conn.baseUrl === OPENROUTER_URL ? '' : conn.baseUrl,
              })
            }
            options={[
              { value: 'openrouter', label: 'OpenRouter' },
              { value: 'custom', label: 'Custom (OpenAI-compatible)' },
            ]}
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
            {conn.provider === 'openrouter'
              ? 'One key, hundreds of models. Requests go straight from this browser to openrouter.ai.'
              : 'Any OpenAI-compatible server — Ollama, LM Studio, llama.cpp, vLLM, or a proxy on your LAN.'}
          </p>
        </div>

        {conn.provider === 'openrouter' ? (
          <>
            <Field
              label="OpenRouter API key"
              hint={
                <>
                  Kept only in this browser’s local storage and sent to this endpoint with each request. Create a key at{' '}
                  <a
                    href="https://openrouter.ai/keys"
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent hover:underline"
                  >
                    openrouter.ai/keys
                  </a>
                  .
                </>
              }
            >
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  aria-label="OpenRouter API key"
                  value={conn.apiKey}
                  onChange={(e) => patch({ apiKey: e.target.value.trim() })}
                  placeholder="sk-or-v1-…"
                  autoComplete="off"
                  spellCheck={false}
                  className={`${inputCls} pr-11 font-mono text-[13px]`}
                />
                <button
                  type="button"
                  aria-label={showKey ? 'Hide key' : 'Show key'}
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute top-1/2 right-1.5 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </Field>

            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500 hover:text-zinc-300"
            >
              <ChevronDown size={13} className={cx('transition', advancedOpen && 'rotate-180')} /> Advanced — API base URL
            </button>
            {advancedOpen && (
              <Field label="Base URL" hint="Only change this for an OpenRouter-compatible proxy. Default: https://openrouter.ai/api/v1">
                <input
                  aria-label="Base URL"
                  className={`${inputCls} font-mono text-[13px]`}
                  value={conn.baseUrl}
                  onChange={(e) => patch({ baseUrl: e.target.value.trim() })}
                  placeholder="https://openrouter.ai/api/v1"
                  spellCheck={false}
                />
              </Field>
            )}
          </>
        ) : (
          <>
            <Field
              label="Base URL"
              hint="Include /v1. On a phone talking to a PC on your Wi-Fi, use the PC’s LAN address, e.g. http://192.168.1.20:11434/v1"
            >
              <input
                aria-label="Custom base URL"
                className={`${inputCls} font-mono text-[13px]`}
                value={conn.baseUrl}
                onChange={(e) => patch({ baseUrl: e.target.value.trim() })}
                placeholder="http://127.0.0.1:11434/v1"
                spellCheck={false}
                autoCapitalize="off"
              />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Ollama', url: 'http://127.0.0.1:11434/v1' },
                { label: 'LM Studio', url: 'http://127.0.0.1:1234/v1' },
                { label: 'llama.cpp', url: 'http://127.0.0.1:8080/v1' },
                { label: 'Local Mock', url: 'http://127.0.0.1:8123/v1' },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => patch({ baseUrl: p.url })}
                  className="tap-highlight rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-400 hover:text-white"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <Field label="API key (optional)" hint="Most local servers don’t need one. Leave empty if unsure.">
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  aria-label="Custom API key"
                  value={conn.apiKey}
                  onChange={(e) => patch({ apiKey: e.target.value.trim() })}
                  placeholder="not needed for local servers"
                  autoComplete="off"
                  spellCheck={false}
                  className={`${inputCls} pr-11 font-mono text-[13px]`}
                />
                <button
                  type="button"
                  aria-label={showKey ? 'Hide key' : 'Show key'}
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute top-1/2 right-1.5 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </Field>
          </>
        )}

        <Field
          label="Model"
          hint={
            conn.provider === 'openrouter'
              ? 'Pick from OpenRouter’s catalogue or paste any model id.'
              : 'Pick from the server’s list or type the model name exactly as the server reports it.'
          }
        >
          <div className="flex gap-2">
            <input
              aria-label="Model"
              className={`${inputCls} font-mono text-[13px]`}
              value={conn.model}
              onChange={(e) => patch({ model: e.target.value.trim() })}
              placeholder={conn.provider === 'openrouter' ? 'e.g. deepseek/deepseek-chat' : 'e.g. llama3.1:8b'}
              list="everquill-model-list"
              spellCheck={false}
              autoCapitalize="off"
            />
            <Button variant="soft" size="md" onClick={toggleBrowse}>
              {browseOpen ? 'Close' : 'Browse'}
              <ChevronDown size={14} className={cx('transition', browseOpen && 'rotate-180')} />
            </Button>
          </div>
          <datalist id="everquill-model-list">
            {models.slice(0, 400).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </datalist>
        </Field>

        {browseOpen && (
          <div className="anim-rise space-y-2 rounded-2xl border border-white/10 bg-black/25 p-3">
            <div className="flex items-center gap-2">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search models by name or id…"
                className={`${inputCls} h-9`}
                autoFocus
              />
              <IconButton label="Refresh model list" onClick={() => void refreshModels()} disabled={loading}>
                {loading ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} />}
              </IconButton>
            </div>
            {modelErr && <p className="text-xs leading-relaxed text-rose-300">{modelErr}</p>}
            {loading && models.length === 0 && (
              <div className="space-y-1.5 p-1">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="skeleton h-9 rounded-xl" />
                ))}
              </div>
            )}
            {!loading && models.length === 0 && !modelErr && (
              <p className="px-1 py-3 text-xs text-zinc-500">
                No models loaded yet. Hit refresh to fetch the list from {conn.baseUrl || 'the server'}.
              </p>
            )}
            {models.length > 0 && (
              <div className="scroll-thin max-h-72 overflow-y-auto rounded-xl border border-white/[0.07] bg-black/25">
                {filtered.length === 0 && <p className="p-3 text-xs text-zinc-500">No model matches “{query}”.</p>}
                {filtered.slice(0, 100).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      patch({ model: m.id });
                      setBrowseOpen(false);
                    }}
                    className={cx(
                      'flex w-full items-start gap-2 border-b border-white/[0.04] px-3 py-2 text-left transition last:border-b-0 hover:bg-white/[0.05]',
                      m.id === conn.model && 'bg-accent-softer',
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-zinc-100">{m.name}</span>
                      <span className="block truncate font-mono text-[10px] text-zinc-500">{m.id}</span>
                    </span>
                    <span className="shrink-0 text-right text-[10px] leading-tight text-zinc-500">
                      {m.context ? <span className="block">{formatContext(m.context)} ctx</span> : null}
                      {m.promptPrice ? <span className="block">{m.promptPrice} in</span> : null}
                      {m.completionPrice ? <span className="block">{m.completionPrice} out</span> : null}
                    </span>
                    {m.id === conn.model && <Check size={14} className="text-accent mt-1 shrink-0" />}
                  </button>
                ))}
                {filtered.length > 100 && (
                  <p className="px-3 py-2 text-[11px] text-zinc-500">
                    Showing 100 of {filtered.length} — keep typing to narrow it down.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="soft" size="sm" onClick={() => void runTest()} disabled={test.state === 'busy'}>
            {test.state === 'busy' ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} className="text-accent" />}
            Test connection
          </Button>
          {test.msg && (
            <span className={cx('text-xs leading-relaxed', test.state === 'ok' ? 'text-emerald-300' : 'text-rose-300')}>
              {test.msg}
            </span>
          )}
        </div>
      </div>

      {/* per-extension model routing lives inside each extension's own settings */}
      <div className="flex items-start gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.05] text-zinc-400">
          <KeyRound size={15} />
        </span>
        <p className="min-w-0 text-[11.5px] leading-relaxed text-zinc-500">
          Extensions that talk to a model — like the Story recap — choose their own connection and model inside
          <span className="text-zinc-300"> Settings → Extensions → the extension’s settings</span>. Chat keeps using the
          connection marked <span className="text-zinc-300">●</span> here, so a cheap summarizer never changes your
          roleplay model.
        </p>
      </div>

      <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4 text-[11px] leading-relaxed text-zinc-500">
        <div className="flex items-center gap-2 text-zinc-300">
          <KeyRound size={13} className="text-accent" /> Privacy
        </div>
        <p className="mt-1.5">
          Keys are saved with your settings — in this browser, or in the project’s{' '}
          <span className="text-zinc-300">data/</span> folder when Everquill runs on its bundled server — and are
          sent only to their own endpoint. Chats and characters never leave your devices.
        </p>
      </div>
    </div>
  );
}
