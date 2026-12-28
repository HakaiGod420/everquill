import { useState } from 'react';
import { ChevronDown, Globe, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { LoreEntry, World } from '../types';
import { generateWorld, newWorldEntryId } from '../lib/worldgen';
import { cx, errorMessage } from '../lib/util';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { Button, inputCls, textareaCls } from './ui';
import { RoutePicker } from './RoutePicker';

/* ================================================================== */
/* Settings → Worlds: standalone worldbooks you can switch on          */
/* ================================================================== */

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition',
        checked ? 'gradient-accent border-transparent' : 'border-white/15 bg-white/10',
      )}
    >
      <span
        className={cx(
          'absolute left-0 h-5 w-5 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-[22px]' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

const newWorld = (name = 'New world'): World => {
  const now = Date.now();
  return {
    id: `world_${Math.random().toString(36).slice(2, 9)}`,
    name,
    description: '',
    entries: [],
    scanDepth: 4,
    tokenBudget: 1500,
    recursive: false,
    createdAt: now,
    updatedAt: now,
  };
};

const newEntry = (index: number): LoreEntry => ({
  id: newWorldEntryId(),
  name: `Entry ${index + 1}`,
  keys: [],
  secondaryKeys: [],
  content: '',
  enabled: true,
  constant: false,
  selective: false,
  caseSensitive: false,
  insertionOrder: (index + 1) * 100,
  position: 'before',
  depth: 4,
  role: 'system',
});

function EntryEditor({
  entry,
  onPatch,
  onRemove,
}: {
  entry: LoreEntry;
  onPatch: (patch: Partial<LoreEntry>) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(!entry.content.trim());
  return (
    <div className="rounded-xl border border-white/[0.06] bg-black/25">
      <div className="flex items-center gap-2 px-2.5 py-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="tap-highlight flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronDown size={14} className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12.5px] font-medium text-zinc-200">{entry.name || 'Untitled entry'}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-500">
              {entry.constant ? (
                <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-1.5 py-px text-amber-200">
                  always on
                </span>
              ) : entry.keys.length > 0 ? (
                <span className="truncate">{entry.keys.join(', ')}</span>
              ) : (
                <span className="text-zinc-600">no keywords — never fires</span>
              )}
              {!entry.enabled && <span className="text-zinc-600">· off</span>}
            </span>
          </span>
        </button>
        <Switch
          checked={entry.enabled}
          onChange={(v) => onPatch({ enabled: v })}
          label={`Enable entry ${entry.name || 'entry'}`}
        />
        <button
          type="button"
          aria-label={`Remove entry ${entry.name || 'entry'}`}
          title="Remove this entry"
          onClick={onRemove}
          className="tap-highlight grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-300"
        >
          <Trash2 size={14} />
        </button>
      </div>
      {open && (
        <div className="space-y-2 border-t border-white/[0.06] px-2.5 py-2.5">
          <input
            aria-label="Entry name"
            className={`${inputCls} text-[12.5px]`}
            placeholder="Entry name"
            value={entry.name}
            onChange={(e) => onPatch({ name: e.target.value })}
          />
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-2.5 py-2">
            <span className="min-w-0 flex-1 text-[11px] leading-snug text-zinc-400">
              Always in prompt
              <span className="block text-[10.5px] text-zinc-600">
                Ignore keywords — inject this entry into every reply (world rules, cosmology, hard facts).
              </span>
            </span>
            <Switch
              checked={entry.constant}
              onChange={(v) => onPatch({ constant: v })}
              label={`Always in prompt: ${entry.name || 'entry'}`}
            />
          </div>
          {!entry.constant && (
            <label className="block">
              <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
                Keywords (comma separated)
              </span>
              <input
                aria-label="Entry keywords"
                className={`${inputCls} text-[12.5px]`}
                placeholder="e.g. silver keep, the keep, aldric"
                value={entry.keys.join(', ')}
                onChange={(e) =>
                  onPatch({
                    keys: e.target.value
                      .split(',')
                      .map((k) => k.trim())
                      .filter((k) => k.length > 0),
                  })
                }
              />
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Content</span>
            <textarea
              aria-label="Entry content"
              className={`${textareaCls} text-[12.5px] leading-relaxed`}
              rows={4}
              placeholder="The world fact this entry tells the model."
              value={entry.content}
              onChange={(e) => onPatch({ content: e.target.value })}
            />
          </label>
        </div>
      )}
    </div>
  );
}

export function WorldsTab() {
  const s = useSettings();
  const toast = useUi((st) => st.toast);
  const worlds = s.worlds ?? [];
  const activeIds = s.activeWorldIds ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiErr, setAiErr] = useState<string | null>(null);

  const patchWorld = (id: string, patch: Partial<World>) =>
    s.update({ worlds: worlds.map((w) => (w.id === id ? { ...w, ...patch, updatedAt: Date.now() } : w)) });

  const patchEntry = (worldId: string, entryId: string, patch: Partial<LoreEntry>) => {
    const w = worlds.find((x) => x.id === worldId);
    if (!w) return;
    patchWorld(worldId, { entries: w.entries.map((e) => (e.id === entryId ? { ...e, ...patch } : e)) });
  };

  const addEntry = (worldId: string) => {
    const w = worlds.find((x) => x.id === worldId);
    if (!w) return;
    patchWorld(worldId, { entries: [...w.entries, newEntry(w.entries.length)] });
  };

  const removeEntry = (worldId: string, entryId: string) => {
    const w = worlds.find((x) => x.id === worldId);
    if (!w) return;
    patchWorld(worldId, { entries: w.entries.filter((e) => e.id !== entryId) });
  };

  const toggleActive = (id: string, on: boolean) =>
    s.update({ activeWorldIds: on ? Array.from(new Set([...activeIds, id])) : activeIds.filter((x) => x !== id) });

  const createBlank = () => {
    const w = newWorld(`World ${worlds.length + 1}`);
    s.update({ worlds: [...worlds, w] });
    setOpenId(w.id);
  };

  const removeWorld = (id: string) => {
    s.update({
      worlds: worlds.filter((w) => w.id !== id),
      activeWorldIds: activeIds.filter((x) => x !== id),
    });
    setConfirmId(null);
    if (openId === id) setOpenId(null);
  };

  const runGenerate = async () => {
    if (aiBusy || !aiText.trim()) return;
    setAiBusy(true);
    setAiErr(null);
    try {
      const w = await generateWorld(s, aiText);
      s.update({ worlds: [...worlds, w], activeWorldIds: Array.from(new Set([...activeIds, w.id])) });
      setAiText('');
      setOpenId(w.id);
      toast(`World “${w.name}” generated with ${w.entries.length} entries and switched on.`, 'ok');
    } catch (err) {
      setAiErr(errorMessage(err));
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          <Globe size={17} className="text-sky-300" /> Worlds
        </h2>
        <p className="mt-1 text-[12px] leading-relaxed text-zinc-400">
          Standalone worldbooks — world facts, rules and lore that apply on top of any character. Switch a world on and
          it is added to every prompt: <span className="text-zinc-300">always-on</span> entries go in each reply, keyword
          entries fire when their words appear in recent chat.
        </p>
      </div>

      {/* ---------------- AI world builder ---------------- */}
      <div className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5">
        <div className="text-sm font-medium text-zinc-100">Generate a world with AI</div>
        <p className="text-[11px] leading-relaxed text-zinc-500">
          Describe the world or paste lore text — the model splits it into entries: always-on rules for the big facts and
          keyword entries for places, people and things.
        </p>
        <RoutePicker task="world" title="World generator" />
        <textarea
          aria-label="World instruction"
          className={`${textareaCls} text-[12.5px] leading-relaxed`}
          rows={4}
          placeholder="e.g. a drowned free city ruled by five merchant houses; magic costs memories; a rain-soaked harbor, a black market under the old bridge…"
          value={aiText}
          onChange={(e) => setAiText(e.target.value)}
        />
        {aiErr && (
          <p className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-rose-200">
            {aiErr}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => void runGenerate()} disabled={aiBusy || !aiText.trim()}>
            {aiBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{' '}
            {aiBusy ? 'Generating…' : 'Generate world'}
          </Button>
          <Button variant="soft" size="sm" onClick={createBlank}>
            <Plus size={14} /> New blank world
          </Button>
        </div>
      </div>

      {/* ---------------- world list ---------------- */}
      {worlds.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/10 px-4 py-5 text-center text-[12px] text-zinc-500">
          No worlds yet — generate one above or create a blank world and add entries by hand.
        </p>
      ) : (
        <div className="space-y-2.5">
          {worlds.map((w) => {
            const active = activeIds.includes(w.id);
            const open = openId === w.id;
            const alwaysOn = w.entries.filter((e) => e.enabled && e.constant).length;
            const keyed = w.entries.filter((e) => e.enabled && !e.constant && (e.keys.length > 0 || e.selective)).length;
            return (
              <div key={w.id} className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.025]">
                <div className="flex items-center gap-2.5 px-3.5 py-3">
                  <span
                    className={cx(
                      'grid h-9 w-9 shrink-0 place-items-center rounded-xl',
                      active ? 'bg-sky-400/15 text-sky-200' : 'bg-white/[0.05] text-zinc-500',
                    )}
                  >
                    <Globe size={17} />
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpenId(open ? null : w.id)}
                    aria-expanded={open}
                    className="tap-highlight min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-sm font-medium text-zinc-100">{w.name}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-zinc-500">
                      {w.entries.length} entries · {alwaysOn} always on · {keyed} keyword
                      {w.description ? ` · ${w.description}` : ''}
                    </span>
                  </button>
                  <Switch checked={active} onChange={(v) => toggleActive(w.id, v)} label={`Activate world ${w.name}`} />
                  <ChevronDown
                    size={16}
                    className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')}
                    onClick={() => setOpenId(open ? null : w.id)}
                  />
                </div>

                {open && (
                  <div className="space-y-3 border-t border-white/[0.06] p-3.5">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Name</span>
                        <input
                          aria-label="World name"
                          className={inputCls}
                          value={w.name}
                          onChange={(e) => patchWorld(w.id, { name: e.target.value })}
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
                          Description
                        </span>
                        <input
                          aria-label="World description"
                          className={inputCls}
                          value={w.description}
                          placeholder="One line about this world"
                          onChange={(e) => patchWorld(w.id, { description: e.target.value })}
                        />
                      </label>
                    </div>

                    <div className="space-y-2">
                      {w.entries.length === 0 && (
                        <p className="text-[11.5px] text-zinc-500">No entries yet — add one below.</p>
                      )}
                      {w.entries.map((e) => (
                        <EntryEditor
                          key={e.id}
                          entry={e}
                          onPatch={(patch) => patchEntry(w.id, e.id, patch)}
                          onRemove={() => removeEntry(w.id, e.id)}
                        />
                      ))}
                      <Button variant="soft" size="sm" onClick={() => addEntry(w.id)}>
                        <Plus size={14} /> Add entry
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                      {confirmId === w.id ? (
                        <span className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200">
                          Delete “{w.name}”?
                          <button
                            type="button"
                            onClick={() => removeWorld(w.id)}
                            className="rounded px-1.5 py-0.5 font-medium hover:bg-rose-500/30"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(null)}
                            className="rounded px-1.5 py-0.5 hover:bg-white/10"
                          >
                            No
                          </button>
                        </span>
                      ) : (
                        <Button variant="danger" size="sm" onClick={() => setConfirmId(w.id)}>
                          <Trash2 size={14} /> Delete world
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
