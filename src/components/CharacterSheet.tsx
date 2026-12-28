import { useEffect, useState } from 'react';
import { Check, ChevronDown, Download, Ghost, Image as ImageIcon, Loader2, Plus, Save, Sparkles, Star, Trash2 } from 'lucide-react';
import type { Character, InjectRole, InnerSelfDef, LoreEntry, LorePosition, TaskRoute } from '../types';
import { blankCharacter, exportCardV2, safeFileName } from '../lib/card';
import { exportCharacterPng } from '../lib/files';
import { generateGreeting } from '../lib/greeting';
import { DEFAULT_INNER_RULES, INNER_COLORS, newInnerSelf } from '../lib/innerself';
import { activeConnection, resolveTarget } from '../lib/llm';
import { cx, downloadFile, errorMessage, uid } from '../lib/util';
import { useLibrary } from '../store/library';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import {
  Avatar,
  Button,
  Field,
  IconButton,
  Modal,
  Toggle,
  inputCls,
  selectCls,
  textareaCls,
} from './ui';

type Tab = 'profile' | 'greetings' | 'messages' | 'lore' | 'inners' | 'advanced';

function parseList(text: string): string[] {
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* lore entry card                                                     */
/* ------------------------------------------------------------------ */

function LoreEntryCard({
  entry,
  index,
  expanded,
  onToggle,
  onChange,
  onRemove,
}: {
  entry: LoreEntry;
  index: number;
  expanded: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<LoreEntry>) => void;
  onRemove: () => void;
}) {
  const [keys, setKeys] = useState(entry.keys.join(', '));
  const [secondary, setSecondary] = useState(entry.secondaryKeys.join(', '));

  // Keep local text in sync when the entry identity changes (e.g. another character was opened).
  useEffect(() => {
    setKeys(entry.keys.join(', '));
    setSecondary(entry.secondaryKeys.join(', '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id]);

  const posLabel = entry.position === 'before' ? 'Before' : entry.position === 'after' ? 'After' : `Depth ${entry.depth}`;

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.03]">
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          role="checkbox"
          aria-checked={entry.enabled}
          aria-label="Enable entry"
          onClick={() => onChange({ enabled: !entry.enabled })}
          className={cx(
            'grid h-5 w-5 shrink-0 place-items-center rounded-md border transition',
            entry.enabled ? 'gradient-accent border-transparent text-white' : 'border-white/20 text-transparent',
          )}
        >
          <Check size={12} strokeWidth={3} />
        </button>
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className="min-w-0 flex-1">
            <span className={cx('block truncate text-sm', entry.enabled ? 'text-zinc-100' : 'text-zinc-500 line-through')}>
              {entry.name || `Entry ${index + 1}`}
            </span>
            <span className="block truncate text-[10px] text-zinc-500">
              {entry.constant ? 'Constant' : entry.keys.length ? entry.keys.slice(0, 4).join(', ') : 'No keys'}
              {' · '}
              {posLabel}
            </span>
          </span>
          <ChevronDown size={15} className={cx('shrink-0 text-zinc-500 transition', expanded && 'rotate-180')} />
        </button>
      </div>

      {expanded && (
        <div className="space-y-3 border-t border-white/[0.06] px-3 py-3">
          <Field label="Entry name">
            <input className={inputCls} value={entry.name} onChange={(e) => onChange({ name: e.target.value })} />
          </Field>
          <Field label="Trigger keywords" hint="Comma separated. Case-insensitive unless the flag below is on.">
            <input
              className={inputCls}
              value={keys}
              placeholder="e.g. lantern, guild, captain"
              onChange={(e) => {
                setKeys(e.target.value);
                onChange({ keys: parseList(e.target.value) });
              }}
            />
          </Field>
          <Field label="Content" hint="Injected into the prompt when this entry triggers.">
            <textarea className={textareaCls} rows={4} value={entry.content} onChange={(e) => onChange({ content: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Position">
              <select
                className={selectCls}
                value={entry.position}
                onChange={(e) => onChange({ position: e.target.value as LorePosition })}
              >
                <option value="before">Before character card</option>
                <option value="after">After character card</option>
                <option value="depth">At chat depth</option>
              </select>
            </Field>
            {entry.position === 'depth' ? (
              <>
                <Field label="Depth">
                  <input
                    type="number"
                    min={0}
                    max={64}
                    className={inputCls}
                    value={entry.depth}
                    onChange={(e) => onChange({ depth: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </Field>
                <Field label="Role">
                  <select
                    className={selectCls}
                    value={entry.role}
                    onChange={(e) => onChange({ role: e.target.value as InjectRole })}
                  >
                    <option value="system">System</option>
                    <option value="user">User</option>
                    <option value="assistant">Assistant</option>
                  </select>
                </Field>
              </>
            ) : (
              <Field label="Insertion order">
                <input
                  type="number"
                  className={inputCls}
                  value={entry.insertionOrder}
                  onChange={(e) => onChange({ insertionOrder: Number(e.target.value) || 0 })}
                />
              </Field>
            )}
          </div>
          {entry.position === 'depth' && (
            <Field label="Insertion order">
              <input
                type="number"
                className={inputCls}
                value={entry.insertionOrder}
                onChange={(e) => onChange({ insertionOrder: Number(e.target.value) || 0 })}
              />
            </Field>
          )}
          <Field
            label="Secondary keywords"
            hint="Only used when “requires secondary keyword” is on."
          >
            <input
              className={inputCls}
              value={secondary}
              placeholder="e.g. night, rain"
              onChange={(e) => {
                setSecondary(e.target.value);
                onChange({ secondaryKeys: parseList(e.target.value) });
              }}
            />
          </Field>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                className="accent-[var(--accent)]"
                checked={entry.constant}
                onChange={(e) => onChange({ constant: e.target.checked })}
              />
              Always active
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                className="accent-[var(--accent)]"
                checked={entry.selective}
                onChange={(e) => onChange({ selective: e.target.checked })}
              />
              Requires secondary keyword
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                className="accent-[var(--accent)]"
                checked={entry.caseSensitive}
                onChange={(e) => onChange({ caseSensitive: e.target.checked })}
              />
              Case sensitive
            </label>
          </div>
          <button
            type="button"
            onClick={onRemove}
            className="inline-flex items-center gap-1.5 text-[11px] text-rose-300/80 hover:text-rose-200"
          >
            <Trash2 size={12} /> Remove entry
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* character sheet                                                     */
/* ------------------------------------------------------------------ */

export function CharacterSheet() {
  const sheet = useUi((s) => s.sheet);
  const editingId = useUi((s) => s.editingCharacterId);
  const closeSheet = useUi((s) => s.closeSheet);
  const toast = useUi((s) => s.toast);
  const cards = useLibrary((s) => s.cards);
  const addCharacters = useLibrary((s) => s.addCharacters);
  const updateCard = useLibrary((s) => s.updateCard);
  const deleteCard = useLibrary((s) => s.deleteCard);
  const clearCharacterChats = useLibrary((s) => s.clearCharacterChats);
  const openCharacter = useLibrary((s) => s.openCharacter);

  const open = sheet === 'character';
  const isNew = !editingId || editingId === 'new';
  const existing = !isNew ? cards.find((c) => c.id === editingId) : undefined;
  const existingSnapshot = existing;

  const [draft, setDraft] = useState<Character>(() => blankCharacter());
  const [tagsText, setTagsText] = useState('');
  const [tab, setTab] = useState<Tab>('profile');
  const [dirty, setDirty] = useState(false);
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [exporting, setExporting] = useState(false);
  const settingsNow = useSettings();
  const greetingRoute: TaskRoute = settingsNow.taskRoutes?.greeting ?? { connectionId: null, model: '' };
  const greetingTarget = resolveTarget(settingsNow, greetingRoute);
  const chatConn = activeConnection(settingsNow);
  const setGreetingRoute = (patch: Partial<TaskRoute>) => useSettings.getState().updateTaskRoute('greeting', patch);
  const [genTarget, setGenTarget] = useState<string>('new');
  const [genIdea, setGenIdea] = useState('');
  const [genBusy, setGenBusy] = useState(false);
  const [genErr, setGenErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const base: Character = existingSnapshot ? (JSON.parse(JSON.stringify(existingSnapshot)) as Character) : blankCharacter();
    setDraft(base);
    setTagsText((base.tags ?? []).join(', '));
    setTab('profile');
    setDirty(false);
    setOpenEntry(null);
    setConfirmDelete(false);
    setConfirmClear(false);
    setGenTarget('new');
    setGenIdea('');
    setGenErr(null);
    setGenBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingId]);

  const generateGreetingNow = async () => {
    if (genBusy) return;
    if (!draft.name.trim()) {
      setGenErr('Give the character a name first — the card is the source the greeting is written from.');
      return;
    }
    setGenBusy(true);
    setGenErr(null);
    try {
      const settings = useSettings.getState();
      const target = genTarget === 'first' || genTarget === 'new' ? genTarget : Number(genTarget);
      const text = await generateGreeting(settings, {
        char: draft,
        userName: settings.userName,
        idea: genIdea,
        target,
        maxWords: settings.maxWords,
      });
      if (useUi.getState().sheet !== 'character') return;
      // remember that this opening came from the AI writer: it is not used as a style example next time
      const aiOpenings = [...(draft.aiOpenings ?? []), text];
      if (target === 'first') {
        set({ firstMes: text, aiOpenings });
      } else if (target === 'new') {
        const next = [...draft.alternateGreetings, text];
        set({ alternateGreetings: next, aiOpenings });
        setGenTarget(String(next.length - 1));
      } else {
        set({ alternateGreetings: draft.alternateGreetings.map((g, i) => (i === target ? text : g)), aiOpenings });
      }
      toast('Greeting written — tweak it if you like, then save the character.', 'ok');
    } catch (err) {
      setGenErr(errorMessage(err));
    } finally {
      setGenBusy(false);
    }
  };

  const set = (patch: Partial<Character>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  const save = async () => {
    const name = draft.name.trim();
    if (!name) {
      toast('Give your character a name first.', 'error');
      return;
    }
    const payload: Character = { ...draft, name, tags: parseList(tagsText) };
    // keep only AI-written openings that are still on the card (a hand-edited text is no longer "AI")
    if (payload.aiOpenings) {
      const present = new Set(
        [payload.firstMes, ...payload.alternateGreetings].map((g) => (g ?? '').trim()).filter(Boolean),
      );
      const kept = payload.aiOpenings.map((t) => (t ?? '').trim()).filter((t) => present.has(t));
      payload.aiOpenings = kept.length ? Array.from(new Set(kept)) : undefined;
    }
    if (isNew) {
      const created: Character = {
        ...payload,
        id: uid('char'),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'manual',
        spec: 'everquill',
      };
      const [saved] = await addCharacters([created]);
      toast(`Created ${saved.name}`, 'ok');
      openCharacter(saved.id);
      closeSheet();
    } else if (existingSnapshot) {
      // openings the player just changed — a fresh chat jumps to them instead of showing a stale one
      const focus: string[] = [];
      const prevT = (t: string | undefined) => (t ?? '').trim();
      if (prevT(draft.firstMes) !== prevT(existingSnapshot.firstMes) && prevT(draft.firstMes)) focus.push(prevT(draft.firstMes));
      draft.alternateGreetings.forEach((g, i) => {
        const next = prevT(g);
        if (next && next !== prevT(existingSnapshot.alternateGreetings[i])) focus.push(next);
      });
      await updateCard(existingSnapshot.id, payload, { focusGreetingTexts: focus });
      setDirty(false);
      toast('Character saved', 'ok');
    }
  };

  const exportJson = () => {
    downloadFile(
      `${safeFileName(draft.name)}.json`,
      JSON.stringify(exportCardV2({ ...draft, tags: parseList(tagsText) }), null, 2),
      'application/json',
    );
  };

  const exportPng = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const bytes = await exportCharacterPng({ ...draft, tags: parseList(tagsText) });
      downloadFile(`${safeFileName(draft.name)}.png`, new Blob([bytes as BlobPart], { type: 'image/png' }));
      toast('Card PNG exported — drop it into SillyTavern or keep it as a backup', 'ok');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setExporting(false);
    }
  };

  const doDelete = async () => {
    if (!existingSnapshot) return;
    await deleteCard(existingSnapshot.id);
    toast(`Deleted ${existingSnapshot.name}`, 'ok');
    closeSheet();
  };

  const doClearChats = async () => {
    if (!existingSnapshot) return;
    await clearCharacterChats(existingSnapshot.id);
    setConfirmClear(false);
    toast('Chats cleared', 'ok');
  };

  /* lore helpers */
  const updateLore = (patch: Partial<Character['lorebook']>) => set({ lorebook: { ...draft.lorebook, ...patch } });
  /* inner-self helpers */
  const inners = draft.inners ?? [];
  const updateInner = (id: string, patch: Partial<InnerSelfDef>) =>
    set({ inners: inners.map((d) => (d.id === id ? { ...d, ...patch } : d)) });
  const addInner = () => {
    const d = newInnerSelf(draft.name, inners.length, inners.length);
    set({ inners: [...inners, { ...d, name: `${draft.name || 'Character'}'s inner self ${inners.length + 1}` }] });
  };
  const removeInner = (id: string) => set({ inners: inners.filter((d) => d.id !== id) });
  const updateEntry = (id: string, patch: Partial<LoreEntry>) =>
    updateLore({ entries: draft.lorebook.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
  const addEntry = () => {
    const id = uid('lore');
    updateLore({
      entries: [
        ...draft.lorebook.entries,
        {
          id,
          name: `Lore ${draft.lorebook.entries.length + 1}`,
          keys: [],
          secondaryKeys: [],
          content: '',
          enabled: true,
          constant: false,
          selective: false,
          caseSensitive: false,
          insertionOrder: draft.lorebook.entries.length,
          position: 'before',
          depth: 4,
          role: 'system',
        },
      ],
    });
    setOpenEntry(id);
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'profile', label: 'Profile' },
    { id: 'greetings', label: `Greetings · ${1 + draft.alternateGreetings.length}` },
    { id: 'messages', label: 'Dialogue' },
    { id: 'lore', label: `Lorebook${draft.lorebook.entries.length ? ` · ${draft.lorebook.entries.length}` : ''}` },
    { id: 'inners', label: `Inner selves${draft.inners?.length ? ` · ${draft.inners.length}` : ''}` },
    { id: 'advanced', label: 'Advanced' },
  ];

  return (
    <Modal
      open={open}
      onClose={closeSheet}
      size="xl"
      full
      title={
        <span className="flex items-center gap-2">
          {isNew ? 'New character' : draft.name || 'Character'}
          {draft.fav && <Star size={14} className="text-amber-300" fill="currentColor" />}
        </span>
      }
      subtitle={isNew ? 'Craft a card from scratch — stored only on this device' : `Card sheet · ${draft.spec || draft.source}`}
      footer={
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
          <div className="flex items-center gap-2">
            <Button variant="soft" size="sm" onClick={exportJson} title="Export as SillyTavern V2 JSON">
              <Download size={14} /> JSON
            </Button>
            <Button variant="soft" size="sm" onClick={() => void exportPng()} disabled={exporting} title="Export as a PNG character card">
              {exporting ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />} PNG
            </Button>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="md" className="hidden sm:inline-flex" onClick={closeSheet}>
              Close
            </Button>
            <Button variant="primary" size="md" className="shrink-0 whitespace-nowrap" onClick={() => void save()} disabled={!isNew && !dirty}>
              {!isNew && !dirty ? <Check size={16} /> : <Save size={16} />}
              {isNew ? 'Create character' : dirty ? 'Save changes' : 'Saved'}
            </Button>
          </div>
        </div>
      }
    >
      {/* tabs */}
      <div className="sticky top-0 z-10 flex gap-1 overflow-x-auto border-b border-white/[0.06] bg-ink-900/90 px-4 py-2 backdrop-blur-xl no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cx(
              'tap-highlight shrink-0 rounded-xl px-3 py-1.5 text-xs font-medium whitespace-nowrap',
              tab === t.id ? 'bg-accent-soft text-white border border-accent-soft' : 'border border-transparent text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="px-4 py-5 sm:px-6">
        {/* ------------------------------ profile ------------------------------ */}
        {tab === 'profile' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-4 sm:flex-row">
              <div className="flex flex-col items-center gap-2">
                <Avatar
                  name={draft.name || '?'}
                  src={draft.avatar}
                  className="h-32 w-28 rounded-2xl shadow-xl shadow-black/40"
                  textClass="text-5xl"
                />
                <span className="text-[10px] text-zinc-500">{draft.avatar ? 'Card artwork' : 'Generated initial'}</span>
              </div>
              <div className="flex-1 space-y-3">
                <Field label="Name">
                  <input
                    className={`${inputCls} text-base`}
                    value={draft.name}
                    onChange={(e) => set({ name: e.target.value })}
                    placeholder="e.g. Liana Moreau"
                  />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Creator">
                    <input className={inputCls} value={draft.creator} onChange={(e) => set({ creator: e.target.value })} />
                  </Field>
                  <Field label="Tags" hint="Comma separated">
                    <input
                      className={inputCls}
                      value={tagsText}
                      placeholder="fantasy, slow burn"
                      onChange={(e) => {
                        setTagsText(e.target.value);
                        set({ tags: parseList(e.target.value) });
                      }}
                    />
                  </Field>
                </div>
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-3">
                  <Toggle
                    checked={draft.fav}
                    onChange={(v) => set({ fav: v })}
                    label="Favourite"
                    hint="Pinned to the top of your character list"
                  />
                </div>
              </div>
            </div>

            <Field
              label="Description"
              hint="Who {{char}} is: appearance, history, mannerisms, relationships. Macros like {{user}} and {{char}} work here."
            >
              <textarea
                className={textareaCls}
                rows={8}
                value={draft.description}
                onChange={(e) => set({ description: e.target.value })}
                placeholder="Describe the character…"
              />
            </Field>
            <Field label="Personality" hint="Traits, quirks, contradictions, voice.">
              <textarea className={textareaCls} rows={4} value={draft.personality} onChange={(e) => set({ personality: e.target.value })} />
            </Field>
            <Field label="Scenario" hint="Where and when the story starts, and what is at stake.">
              <textarea className={textareaCls} rows={4} value={draft.scenario} onChange={(e) => set({ scenario: e.target.value })} />
            </Field>
            <Field label="Creator notes" hint="For your eyes only — never sent to the model.">
              <textarea className={textareaCls} rows={3} value={draft.creatorNotes} onChange={(e) => set({ creatorNotes: e.target.value })} />
            </Field>
          </div>
        )}

        {/* ------------------------------ greetings ------------------------------ */}
        {tab === 'greetings' && (
          <div className="space-y-5">
            <Field
              label="First message"
              hint="The opening scene of every new chat. {{user}} and {{char}} are replaced automatically."
            >
              <textarea
                className={textareaCls}
                rows={10}
                value={draft.firstMes}
                onChange={(e) => set({ firstMes: e.target.value })}
                placeholder="*Rain drums on the window as…*"
              />
            </Field>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium tracking-wide text-zinc-300">
                  Alternate greetings ({draft.alternateGreetings.length})
                </span>
                <Button
                  variant="soft"
                  size="xs"
                  onClick={() => set({ alternateGreetings: [...draft.alternateGreetings, ''] })}
                >
                  <Plus size={12} /> Add greeting
                </Button>
              </div>
              {draft.alternateGreetings.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-white/10 px-4 py-5 text-center text-xs text-zinc-500">
                  No alternate openings yet. Each one becomes a swipeable “Opening” at the start of a new chat.
                </p>
              ) : (
                <div className="space-y-3">
                  {draft.alternateGreetings.map((g, i) => (
                    <div key={i} className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-2">
                      <div className="mb-1.5 flex items-center justify-between px-1">
                        <span className="text-[11px] text-zinc-400">Greeting {i + 2}</span>
                        <IconButton
                          label="Remove greeting"
                          className="h-7 w-7"
                          onClick={() => set({ alternateGreetings: draft.alternateGreetings.filter((_, j) => j !== i) })}
                        >
                          <Trash2 size={13} />
                        </IconButton>
                      </div>
                      <textarea
                        className={`${textareaCls} border-transparent bg-black/20`}
                        rows={5}
                        value={g}
                        onChange={(e) =>
                          set({ alternateGreetings: draft.alternateGreetings.map((x, j) => (j === i ? e.target.value : x)) })
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ---------------- AI greeting writer ---------------- */}
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
              <div className="flex items-start gap-3">
                <span className="gradient-accent grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white">
                  <Sparkles size={16} />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-zinc-200">Write a greeting with AI</div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500">
                    Uses the whole card — description, personality, scenario, character notes, example dialogue and your
                    other openings as style references — plus the idea you type below. Writes with{' '}
                    <span className="text-zinc-300">
                      {greetingTarget.connectionName} · {greetingTarget.model || 'no model set'}
                    </span>
                    {greetingTarget.model ? '' : ' — pick a model in Settings → Connection first'}; reasoning:{' '}
                    {settingsNow.reasoningEffort === 'off'
                      ? 'off'
                      : settingsNow.thinkingBudget > 0
                        ? `budget ${settingsNow.thinkingBudget} tokens`
                        : settingsNow.reasoningEffort}
                    .
                  </p>
                </div>
              </div>
              <div className="mt-3 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Connection" hint="Use a cheap profile for drafts, your main one for the best prose.">
                    <div className="relative">
                      <select
                        aria-label="Greeting connection"
                        className={`${selectCls} pr-9`}
                        value={greetingRoute.connectionId ?? ''}
                        onChange={(e) => setGreetingRoute({ connectionId: e.target.value || null })}
                      >
                        <option value="">Same as chat ({chatConn.name})</option>
                        {settingsNow.connections.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {c.id === settingsNow.activeConnectionId ? ' · chat' : ''} — {c.model || 'no model'}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={16} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400" />
                    </div>
                  </Field>
                  <Field label="Model (optional)" hint="Blank = the connection’s own model.">
                    <input
                      aria-label="Greeting model"
                      className={inputCls}
                      value={greetingRoute.model ?? ''}
                      onChange={(e) => setGreetingRoute({ model: e.target.value })}
                      placeholder={greetingTarget.model || 'connection model'}
                    />
                  </Field>
                </div>
                <Field label="Write it into">
                  <div className="relative">
                    <select
                      aria-label="Greeting target"
                      className={`${selectCls} pr-9`}
                      value={genTarget}
                      onChange={(e) => setGenTarget(e.target.value)}
                    >
                      <option value="new">New alternate greeting</option>
                      <option value="first">First message</option>
                      {draft.alternateGreetings.map((_, i) => (
                        <option key={i} value={String(i)}>
                          Greeting {i + 2} (replace)
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={16} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400" />
                  </div>
                </Field>
                <Field
                  label="Your idea — what should happen in this opening?"
                  hint="One or two lines is plenty: who, where, the mood, the situation, what you want her/him to do or say. Empty = let the model invent something that fits the card."
                >
                  <textarea
                    aria-label="Greeting idea"
                    className={textareaCls}
                    rows={3}
                    value={genIdea}
                    onChange={(e) => setGenIdea(e.target.value)}
                    placeholder={'e.g. "first meeting on a rainy night — she does not trust me yet" or "I wake up in her tavern after a party, she is already teasing me"'}
                  />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" size="sm" onClick={() => void generateGreetingNow()} disabled={genBusy}>
                    {genBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    {genBusy ? 'Writing the greeting…' : 'Generate greeting'}
                  </Button>
                  {genErr && <span className="text-[11.5px] leading-relaxed text-rose-300">{genErr}</span>}
                </div>
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  The result lands in the field above as an unsaved edit — read it, change anything you want, then hit
                  Save (or Create character). The chosen connection/model is remembered for next time. Reasoning
                  follows your global Reasoning effort / Thinking budget (Settings → Generation) — models that think
                  first get extra token room so the greeting isn’t cut off.
                </p>
              </div>
            </div>

          </div>
        )}

        {/* ------------------------------ example dialogue ------------------------------ */}
        {tab === 'messages' && (
          <div className="space-y-5">
            <Field
              label="Example dialogue"
              hint="Few-shot examples of how {{char}} talks. Use <START> to separate scenes and {{user}}: / {{char}}: to label lines."
            >
              <textarea
                className={textareaCls}
                rows={7}
                value={draft.mesExample}
                onChange={(e) => set({ mesExample: e.target.value })}
                placeholder={'<START>\n{{user}}: You’re late.\n{{char}}: *She shrugs off her coat.* The rain had opinions.'}
              />
            </Field>
          </div>
        )}

        {/* ------------------------------ lorebook ------------------------------ */}
        {tab === 'lore' && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Lorebook name">
                <input
                  className={inputCls}
                  value={draft.lorebook.name}
                  onChange={(e) => updateLore({ name: e.target.value })}
                  placeholder={`${draft.name || 'Character'}'s world`}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Scan depth" hint="Messages scanned">
                  <input
                    type="number"
                    min={1}
                    max={50}
                    className={inputCls}
                    value={draft.lorebook.scanDepth}
                    onChange={(e) => updateLore({ scanDepth: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </Field>
                <Field label="Token budget" hint="0 = no cap">
                  <input
                    type="number"
                    min={0}
                    step={64}
                    className={inputCls}
                    value={draft.lorebook.tokenBudget}
                    onChange={(e) => updateLore({ tokenBudget: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </Field>
              </div>
            </div>
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-3">
              <Toggle
                checked={draft.lorebook.recursive}
                onChange={(v) => updateLore({ recursive: v })}
                label="Recursive scanning"
                hint="Entries unlocked by a keyword can trigger further entries"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-medium tracking-wide text-zinc-300">
                Entries ({draft.lorebook.entries.length})
              </span>
              <Button variant="soft" size="xs" onClick={addEntry}>
                <Plus size={12} /> Add entry
              </Button>
            </div>

            {draft.lorebook.entries.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center text-xs leading-relaxed text-zinc-500">
                No lorebook entries. Add keywords that pull hidden world details into the prompt when they come up in
                chat.
              </p>
            ) : (
              <div className="space-y-2">
                {draft.lorebook.entries.map((entry, i) => (
                  <LoreEntryCard
                    key={entry.id}
                    entry={entry}
                    index={i}
                    expanded={openEntry === entry.id}
                    onToggle={() => setOpenEntry((cur) => (cur === entry.id ? null : entry.id))}
                    onChange={(patch) => updateEntry(entry.id, patch)}
                    onRemove={() => updateLore({ entries: draft.lorebook.entries.filter((e) => e.id !== entry.id) })}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* ------------------------------ inner selves ------------------------------ */}
        {tab === 'inners' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5">
              <div className="flex items-start gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-fuchsia-400/15 text-fuchsia-200">
                  <Ghost size={15} />
                </span>
                <div className="min-w-0 text-[11.5px] leading-relaxed text-zinc-500">
                  <p className="text-[12.5px] font-medium text-zinc-200">Inner selves of this card</p>
                  <p className="mt-0.5">
                    A hidden counterpart for each AI character on this card — its unspoken thoughts, instincts and
                    wants. They act, move, dress, watch, wander and speak telepathically as colored bubbles in the
                    chat. {'{{user}}'} never has one. Add several if the card holds several AI characters; each can set
                    who it belongs to, its goal, look, rules, colour and how often it appears.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-medium tracking-wide text-zinc-300">Inner selves ({inners.length})</span>
              <Button variant="soft" size="xs" onClick={addInner}>
                <Plus size={12} /> Add inner self
              </Button>
            </div>

            {inners.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/10 px-4 py-6 text-center text-xs leading-relaxed text-zinc-500">
                None defined. A default inner self is used automatically when the Inner selves extension is on — add
                one here to give it a name, goal and look, or to add more than one.
              </p>
            ) : (
              <div className="space-y-3">
                {inners.map((d) => (
                  <div key={d.id} className="space-y-3 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-xl"
                        style={{ background: `${d.color}24`, color: d.color }}
                      >
                        <Ghost size={15} />
                      </span>
                      <input
                        aria-label="Inner self name"
                        className={`${inputCls} min-w-0 flex-1`}
                        value={d.name}
                        placeholder="Name, e.g. Vesper"
                        onChange={(e) => updateInner(d.id, { name: e.target.value })}
                      />
                      <button
                        type="button"
                        aria-label={`Remove inner self ${d.name}`}
                        onClick={() => removeInner(d.id)}
                        className="tap-highlight grid h-9 w-9 shrink-0 place-items-center rounded-xl text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Belongs to character" hint="An AI character on this card — never {{user}}.">
                        <input
                          aria-label="Inner self character"
                          className={inputCls}
                          value={d.character}
                          placeholder={draft.name || 'Character name'}
                          onChange={(e) => updateInner(d.id, { character: e.target.value })}
                        />
                      </Field>
                      <Field label="How often it appears" hint="0 = rare … 10 = almost every reply">
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={0}
                            max={10}
                            step={1}
                            aria-label="Inner self frequency"
                            value={d.frequency}
                            onChange={(e) => updateInner(d.id, { frequency: Number(e.target.value) })}
                            className="h-1.5 min-w-0 flex-1 accent-[var(--accent)]"
                          />
                          <span className="w-8 shrink-0 text-right text-[12px] tabular-nums text-zinc-300">{d.frequency}/10</span>
                        </div>
                      </Field>
                    </div>

                    <Field label="Goal" hint="What it wants — the drive behind its choices.">
                      <input
                        aria-label="Inner self goal"
                        className={inputCls}
                        value={d.goal}
                        placeholder="e.g. to be acknowledged, to protect her, to take her place"
                        onChange={(e) => updateInner(d.id, { goal: e.target.value })}
                      />
                    </Field>

                    <Field label="Role / nature" hint="What it is and how it relates to its counterpart.">
                      <textarea
                        aria-label="Inner self role"
                        className={`${textareaCls} text-[12.5px]`}
                        rows={2}
                        value={d.role}
                        onChange={(e) => updateInner(d.id, { role: e.target.value })}
                      />
                    </Field>

                    <Field label="Look / default outfit" hint="Optional — what it wears when first seen.">
                      <input
                        aria-label="Inner self appearance"
                        className={inputCls}
                        value={d.appearance}
                        placeholder="e.g. a mirrored dress of smoke, barefoot"
                        onChange={(e) => updateInner(d.id, { appearance: e.target.value })}
                      />
                    </Field>

                    <Field label="Rules" hint="Behaviour rules for this inner self only.">
                      <textarea
                        aria-label="Inner self rules"
                        className={`${textareaCls} text-[12.5px] leading-relaxed`}
                        rows={3}
                        value={d.rules}
                        onChange={(e) => updateInner(d.id, { rules: e.target.value })}
                      />
                    </Field>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Colour</span>
                      {INNER_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-label={`Inner self colour ${c}`}
                          aria-pressed={d.color === c}
                          onClick={() => updateInner(d.id, { color: c })}
                          className={cx(
                            'h-6 w-6 rounded-full transition',
                            d.color === c ? 'ring-2 ring-white/80 ring-offset-2 ring-offset-[#0c0c17]' : 'opacity-70 hover:opacity-100',
                          )}
                          style={{ background: c }}
                        />
                      ))}
                      <label className="ml-auto flex items-center gap-2 text-[11.5px] text-zinc-400">
                        Enabled
                        <Toggle
                          checked={d.enabled}
                          onChange={(v) => updateInner(d.id, { enabled: v })}
                          label={`Enable inner self ${d.name}`}
                        />
                      </label>
                    </div>

                    {d.rules !== DEFAULT_INNER_RULES && (
                      <button
                        type="button"
                        onClick={() => updateInner(d.id, { rules: DEFAULT_INNER_RULES })}
                        className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-200"
                      >
                        Reset rules to default
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ------------------------------ advanced ------------------------------ */}
        {tab === 'advanced' && (
          <div className="space-y-5">
            <Field label="Character system prompt" hint="Optional. Appended after the preset's system prompt.">
              <textarea
                className={textareaCls}
                rows={4}
                value={draft.systemPrompt}
                onChange={(e) => set({ systemPrompt: e.target.value })}
              />
            </Field>
            <Field
              label="Post-history instructions"
              hint="Injected after the chat history on every turn (depth 0). Use sparingly — small reminders work best."
            >
              <textarea
                className={textareaCls}
                rows={3}
                value={draft.postHistoryInstructions}
                onChange={(e) => set({ postHistoryInstructions: e.target.value })}
              />
            </Field>

            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5">
              <div className="mb-2 text-xs font-medium tracking-wide text-zinc-300">Depth prompt (card extension)</div>
              <Field label="Prompt" hint="Injected into the chat at the depth below. Empty = disabled.">
                <textarea
                  className={textareaCls}
                  rows={3}
                  value={draft.depthPrompt?.prompt ?? ''}
                  onChange={(e) =>
                    set({
                      depthPrompt: {
                        prompt: e.target.value,
                        depth: draft.depthPrompt?.depth ?? 4,
                        role: draft.depthPrompt?.role ?? 'system',
                      },
                    })
                  }
                />
              </Field>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Depth">
                  <input
                    type="number"
                    min={0}
                    max={64}
                    className={inputCls}
                    value={draft.depthPrompt?.depth ?? 4}
                    onChange={(e) =>
                      set({
                        depthPrompt: {
                          prompt: draft.depthPrompt?.prompt ?? '',
                          depth: Math.max(0, Number(e.target.value) || 0),
                          role: draft.depthPrompt?.role ?? 'system',
                        },
                      })
                    }
                  />
                </Field>
                <Field label="Role">
                  <select
                    className={selectCls}
                    value={draft.depthPrompt?.role ?? 'system'}
                    onChange={(e) =>
                      set({
                        depthPrompt: {
                          prompt: draft.depthPrompt?.prompt ?? '',
                          depth: draft.depthPrompt?.depth ?? 4,
                          role: e.target.value as InjectRole,
                        },
                      })
                    }
                  >
                    <option value="system">System</option>
                    <option value="user">User</option>
                    <option value="assistant">Assistant</option>
                  </select>
                </Field>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Talkativeness" hint="Preserved from the card; used by group chats in SillyTavern.">
                <input className={inputCls} value={draft.talkativeness} onChange={(e) => set({ talkativeness: e.target.value })} />
              </Field>
              <Field label="Character version">
                <input
                  className={inputCls}
                  value={draft.characterVersion}
                  onChange={(e) => set({ characterVersion: e.target.value })}
                />
              </Field>
            </div>

            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4 text-[11px] leading-relaxed text-zinc-500">
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <span>Source: {draft.source}</span>
                <span>Spec: {draft.spec || 'everquill'}</span>
                <span>ID: {draft.id}</span>
                <span>Words: {(draft.description + ' ' + draft.personality + ' ' + draft.scenario).split(/\s+/).filter(Boolean).length}</span>
              </div>
            </div>

            {!isNew && existingSnapshot && (
              <div className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.04] p-4">
                <div className="text-xs font-medium text-rose-200">Danger zone</div>
                <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                  Deleting removes the card and every chat saved with it from this device.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {confirmClear ? (
                    <span className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-2 py-1 text-[11px] text-zinc-200">
                      Clear all chats with {draft.name}?
                      <button type="button" onClick={() => void doClearChats()} className="rounded-lg px-2 py-0.5 font-medium text-rose-200 hover:bg-rose-500/20">
                        Yes
                      </button>
                      <button type="button" onClick={() => setConfirmClear(false)} className="rounded-lg px-2 py-0.5 hover:bg-white/10">
                        No
                      </button>
                    </span>
                  ) : (
                    <Button variant="soft" size="sm" onClick={() => setConfirmClear(true)}>
                      Clear chats
                    </Button>
                  )}
                  {confirmDelete ? (
                    <span className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200">
                      Delete this character for good?
                      <button type="button" onClick={() => void doDelete()} className="rounded-lg px-2 py-0.5 font-medium hover:bg-rose-500/25">
                        Delete
                      </button>
                      <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg px-2 py-0.5 hover:bg-white/10">
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>
                      <Trash2 size={14} /> Delete character
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
