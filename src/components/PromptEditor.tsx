import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, Layers, Loader2, Plus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import type { InjectRole, Preset } from '../types';
import { blankPreset, freshBlock, getPreset, normalizeBlock } from '../lib/presets';
import { generatePreset, type PresetGenMode } from '../lib/presetgen';
import { collectLegoPieces, presetFromLegoPieces } from '../lib/presetlego';
import { cx, errorMessage } from '../lib/util';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { Button, Field, NumInput, Segmented, Toggle, inputCls, selectCls, textareaCls } from './ui';
import { RoutePicker } from './RoutePicker';

/* ================================================================== */
/* Prompt & rules — phone-first preset editor                          */
/* ================================================================== */

type SectionId = 'system' | 'blocks' | 'switches' | 'note' | 'post' | 'sampling';

const ROLE_LABEL: Record<InjectRole, string> = { system: 'System', user: 'User', assistant: 'AI' };
const ROLE_CHIP: Record<InjectRole, string> = {
  system: 'border-white/15 bg-white/[0.07] text-zinc-200',
  user: 'border-sky-400/30 bg-sky-400/10 text-sky-200',
  assistant: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200',
};

function Section({
  title,
  badge,
  preview,
  open,
  onToggle,
  children,
}: {
  title: string;
  badge?: ReactNode;
  preview?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.03]">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="tap-highlight flex w-full items-center gap-2.5 px-3.5 py-3 text-left hover:bg-white/[0.03]"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium text-zinc-100">{title}</span>
            {badge}
          </span>
          {!open && preview && <span className="mt-0.5 block truncate text-[11px] text-zinc-500">{preview}</span>}
        </span>
        <ChevronDown size={16} className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')} />
      </button>
      {open && <div className="space-y-3 border-t border-white/[0.06] px-3.5 py-3.5">{children}</div>}
    </section>
  );
}

function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center rounded-full border px-1.5 py-px text-[10px] font-medium whitespace-nowrap',
        className ?? 'border-white/10 bg-white/[0.04] text-zinc-400',
      )}
    >
      {children}
    </span>
  );
}

function previewOf(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function PromptTab() {
  const s = useSettings();
  const toast = useUi((st) => st.toast);
  const preset = getPreset(s);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<SectionId>>(new Set<SectionId>(['blocks']));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiMode, setAiMode] = useState<PresetGenMode>('split');
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiErr, setAiErr] = useState<string | null>(null);
  const [legoOpen, setLegoOpen] = useState(false);
  const [legoPicked, setLegoPicked] = useState<string[]>([]);
  const [legoName, setLegoName] = useState('');
  const [legoQuery, setLegoQuery] = useState('');
  const legoPieces = useMemo(() => collectLegoPieces(s.presets), [s.presets]);
  const legoVisible = useMemo(() => {
    const q = legoQuery.trim().toLowerCase();
    if (!q) return legoPieces;
    return legoPieces.filter(
      (p) => p.label.toLowerCase().includes(q) || p.content.toLowerCase().includes(q) || p.sources.some((n) => n.toLowerCase().includes(q)),
    );
  }, [legoPieces, legoQuery]);

  const toggleLego = (key: string) =>
    setLegoPicked((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const createFromLego = () => {
    const picked = legoPieces.filter((p) => legoPicked.includes(p.key));
    if (picked.length === 0) return;
    const made = presetFromLegoPieces(legoName, picked);
    s.addPreset(made);
    s.selectPreset(made.id);
    setLegoOpen(false);
    setLegoPicked([]);
    setLegoName('');
    setLegoQuery('');
    setOpen(new Set<SectionId>(['blocks', 'system']));
    toast(`Preset “${made.name}” built from ${picked.length} saved rule${picked.length === 1 ? '' : 's'} — selected now.`, 'ok');
  };

  // Switching presets: collapse editors so the list reads cleanly from the top.
  useEffect(() => {
    setExpanded(new Set());
    setConfirmDelete(false);
  }, [preset.id]);

  const upd = (recipe: (p: Preset) => Preset) => s.updatePreset(preset.id, recipe);

  const updateBlock = (id: string, patch: Partial<Preset['blocks'][number]>) =>
    upd((p) => ({ ...p, blocks: p.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));

  const removeBlock = (id: string) => upd((p) => ({ ...p, blocks: p.blocks.filter((b) => b.id !== id) }));

  const moveBlock = (id: string, dir: -1 | 1) =>
    upd((p) => {
      const i = p.blocks.findIndex((b) => b.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= p.blocks.length) return p;
      const next = [...p.blocks];
      [next[i], next[j]] = [next[j], next[i]];
      return { ...p, blocks: next };
    });

  const addBlock = () => {
    const b = freshBlock();
    upd((p) => ({ ...p, blocks: [...p.blocks, b] }));
    setExpanded((prev) => new Set(prev).add(b.id));
    setOpen((prev) => new Set(prev).add('blocks'));
  };

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleSection = (id: SectionId) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const createNew = () => {
    const customCount = s.presets.filter((p) => !p.builtin).length;
    const p = blankPreset(`My preset ${customCount + 1}`);
    s.addPreset(p);
    s.selectPreset(p.id);
    setOpen(new Set<SectionId>(['blocks', 'system']));
    toast('New preset created — rename it and build your prompt blocks.', 'ok');
  };

  const duplicate = () => {
    const id = s.duplicatePreset(preset.id);
    if (id) {
      s.selectPreset(id);
      setConfirmDelete(false);
      toast('Preset duplicated — you are editing the copy now.', 'ok');
    }
  };

  const remove = () => {
    s.deletePreset(preset.id);
    setConfirmDelete(false);
    toast('Preset deleted.', 'info');
  };

  const runAi = async () => {
    if (aiBusy || !aiText.trim()) return;
    setAiBusy(true);
    setAiErr(null);
    try {
      // starts from the selected preset: its system prompt, always-on blocks and settings stay in place
      const made = await generatePreset(s, aiMode, aiText, preset);
      s.addPreset(made);
      s.selectPreset(made.id);
      setAiText('');
      setAiOpen(false);
      setOpen(new Set<SectionId>(['blocks', 'system']));
      const added = made.blocks.length - preset.blocks.length;
      toast(`Preset “${made.name}” created with ${added} new rule${added === 1 ? '' : 's'} — selected now.`, 'ok');
    } catch (err) {
      setAiErr(errorMessage(err));
    } finally {
      setAiBusy(false);
    }
  };

  const note = preset.authorNote;
  const jail = preset.jailbreak;
  const blocks = preset.blocks.map(normalizeBlock);
  const activeCount = blocks.filter((b) => b.enabled).length;
  const chatCount = blocks.filter((b) => b.enabled && b.mode === 'chat').length;

  return (
    <div className="space-y-4">
      {/* ---------------- preset picker ---------------- */}
      <div>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium tracking-wide text-zinc-300">Preset</span>
          <span className="text-[11px] text-zinc-500">
            {s.presets.length} saved · {s.presets.filter((p) => !p.builtin).length} custom
          </span>
        </div>
        <div className="relative">
          <select
            aria-label="Preset"
            className={`${selectCls} pr-9`}
            value={preset.id}
            onChange={(e) => s.selectPreset(e.target.value)}
          >
            <optgroup label="Built-in">
              {s.presets
                .filter((p) => p.builtin)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.blocks.filter((b) => b.enabled).length} rules
                  </option>
                ))}
            </optgroup>
            {s.presets.some((p) => !p.builtin) && (
              <optgroup label="Custom">
                {s.presets
                  .filter((p) => !p.builtin)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {p.blocks.filter((b) => b.enabled).length} rules
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
          <ChevronDown size={16} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400" />
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Button variant="soft" size="sm" onClick={createNew}>
            <Plus size={14} /> New preset
          </Button>
          <Button variant="soft" size="sm" onClick={duplicate}>
            <Copy size={14} /> Duplicate
          </Button>
          <Button variant="soft" size="sm" onClick={() => setAiOpen((v) => !v)} title="Build a new preset with AI">
            <Sparkles size={14} /> Build with AI
          </Button>
          <Button variant="soft" size="sm" onClick={() => setLegoOpen((v) => !v)} title="Build a preset from rules you already have">
            <Layers size={14} /> From saved rules
          </Button>
          {s.presets.length > 1 &&
            (confirmDelete ? (
              <span className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200">
                Delete “{preset.name}”?
                <button type="button" onClick={remove} className="rounded px-1.5 py-0.5 font-medium hover:bg-rose-500/30">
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
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} title="Delete this preset">
                <Trash2 size={14} /> Delete
              </Button>
            ))}
        </div>

        {preset.builtin && (
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
            Built-in preset — edits save automatically. Duplicate it for a separate variant, or reset it with Data →
            Restore default presets.
          </p>
        )}

        {legoOpen && (
          <div className="anim-rise mt-3 space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-zinc-100">Build a preset from saved rules</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                  Pick rules like LEGO pieces from any preset you have — built-in, custom, or generated earlier. They are
                  copied into a new custom preset that stays fully editable.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close saved-rules builder"
                onClick={() => setLegoOpen(false)}
                className="tap-highlight grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                aria-label="New preset name"
                className={`${inputCls} min-w-0 flex-1 text-[12.5px]`}
                placeholder="Name for the new preset"
                value={legoName}
                onChange={(e) => setLegoName(e.target.value)}
              />
              <input
                aria-label="Search saved rules"
                className={`${inputCls} min-w-0 flex-1 text-[12.5px]`}
                placeholder="Search rules or presets…"
                value={legoQuery}
                onChange={(e) => setLegoQuery(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
              <span>
                {legoPieces.length} saved rule{legoPieces.length === 1 ? '' : 's'} · {legoPicked.length} selected
              </span>
              <button
                type="button"
                onClick={() => setLegoPicked(legoVisible.map((p) => p.key))}
                className="rounded-lg border border-white/10 px-2 py-0.5 text-zinc-300 hover:bg-white/[0.06]"
              >
                Select all shown
              </button>
              <button
                type="button"
                onClick={() => setLegoPicked([])}
                className="rounded-lg border border-white/10 px-2 py-0.5 text-zinc-300 hover:bg-white/[0.06]"
              >
                Clear
              </button>
            </div>
            <div className="scroll-thin max-h-[22rem] space-y-1.5 overflow-y-auto pr-0.5">
              {legoVisible.length === 0 && (
                <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-[11.5px] text-zinc-500">
                  No saved rules match.
                </p>
              )}
              {legoVisible.map((p) => {
                const on = legoPicked.includes(p.key);
                return (
                  <button
                    key={p.key}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={`Rule ${p.label}`}
                    onClick={() => toggleLego(p.key)}
                    className={cx(
                      'tap-highlight flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition',
                      on ? 'border-accent-soft bg-accent-soft' : 'border-white/[0.07] bg-black/20 hover:bg-white/[0.04]',
                    )}
                  >
                    <span
                      className={cx(
                        'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border',
                        on ? 'border-transparent bg-white/85 text-black' : 'border-white/25 text-transparent',
                      )}
                    >
                      <Check size={11} strokeWidth={3} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12.5px] font-medium text-zinc-100">{p.label}</span>
                        <span className={cx('rounded-full border px-1.5 py-px text-[9.5px] font-medium', ROLE_CHIP[p.role])}>
                          {ROLE_LABEL[p.role]}
                        </span>
                        {p.mode === 'chat' && <span className="text-[10px] text-zinc-500">depth {p.depth}</span>}
                        <span className="text-[10px] text-zinc-500">· {p.sources.slice(0, 2).join(', ')}{p.sources.length > 2 ? ` +${p.sources.length - 2}` : ''}</span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-zinc-400">{p.content}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <Button variant="primary" size="sm" onClick={createFromLego} disabled={legoPicked.length === 0}>
              <Layers size={14} /> Create preset from {legoPicked.length} selected
            </Button>
          </div>
        )}

        {aiOpen && (
          <div className="anim-rise mt-3 space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-zinc-100">Build a new preset with AI</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                  Creates a new custom preset that starts from <span className="text-zinc-300">{preset.name}</span> — its
                  system prompt and always-on blocks stay, the AI rules are added as blocks you can edit.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close AI preset builder"
                onClick={() => setAiOpen(false)}
                className="tap-highlight grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
            <Segmented
              value={aiMode}
              onChange={(v) => {
                setAiMode(v);
                setAiErr(null);
              }}
              options={[
                { value: 'split', label: 'Split my text' },
                { value: 'instruction', label: 'From instruction' },
              ]}
            />
            <textarea
              aria-label="AI preset input"
              className={`${textareaCls} text-[12.5px] leading-relaxed`}
              rows={aiMode === 'split' ? 9 : 4}
              value={aiText}
              placeholder={
                aiMode === 'split'
                  ? 'Paste a big block of rules (e.g. a SillyTavern system prompt). It is split into separate prompt blocks, wording kept almost verbatim and priority order preserved.'
                  : 'Describe the preset you want, e.g. “slow-burn romance, heavy on teasing dialogue, short replies, never speaks for me, dark fantasy tone”.'
              }
              onChange={(e) => setAiText(e.target.value)}
            />
            <p className="text-[11px] leading-relaxed text-zinc-500">
              {aiMode === 'split'
                ? 'Split mode barely rewrites: blocks follow the original wording, one topic per block, most important rules first.'
                : 'Instruction mode writes new rules and blocks for you, based on the selected preset.'}
            </p>
            <RoutePicker task="preset" title="Preset builder" />
            {aiErr && (
              <p className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-rose-200">
                {aiErr}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" onClick={() => void runAi()} disabled={aiBusy || !aiText.trim()}>
                {aiBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{' '}
                {aiBusy ? 'Generating…' : aiMode === 'split' ? 'Split into preset' : 'Generate preset'}
              </Button>
              <span className="text-[11px] text-zinc-500">New preset is selected automatically.</span>
            </div>
          </div>
        )}
      </div>

      {/* ---------------- name + description ---------------- */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Preset name">
          <input className={inputCls} value={preset.name} onChange={(e) => upd((p) => ({ ...p, name: e.target.value }))} />
        </Field>
        <Field label="Short description">
          <input
            className={inputCls}
            value={preset.description}
            placeholder="What is this preset for?"
            onChange={(e) => upd((p) => ({ ...p, description: e.target.value }))}
          />
        </Field>
      </div>

      {/* ---------------- system prompt ---------------- */}
      <Section
        title="System prompt"
        badge={<Pill>Always sent</Pill>}
        preview={previewOf(preset.systemPrompt)}
        open={open.has('system')}
        onToggle={() => toggleSection('system')}
      >
        <p className="text-[11px] leading-relaxed text-zinc-500">
          The main instruction at the top of every request — who the model is and how it writes.{' '}
          <span className="text-zinc-400">{'{{char}}'}</span> and <span className="text-zinc-400">{'{{user}}'}</span>{' '}
          are replaced at send time.
        </p>
        <textarea
          aria-label="System prompt"
          className={`${textareaCls} font-mono text-[12px] leading-relaxed`}
          rows={11}
          value={preset.systemPrompt}
          onChange={(e) => upd((p) => ({ ...p, systemPrompt: e.target.value }))}
        />
      </Section>

      {/* ---------------- prompt blocks ---------------- */}
      <Section
        title="Prompt blocks"
        badge={
          <Pill className="border-white/10 bg-white/[0.05] text-zinc-300">
            {activeCount} on{chatCount ? ` · ${chatCount} in chat` : ''}
          </Pill>
        }
        preview={`${blocks.length} blocks · tap a block to edit its role, placement and text`}
        open={open.has('blocks')}
        onToggle={() => toggleSection('blocks')}
      >
        <p className="text-[11px] leading-relaxed text-zinc-500">
          Blocks run <span className="text-zinc-300">top to bottom</span>, like SillyTavern’s prompt list. Each has a
          role and a spot: <span className="text-zinc-300">In prompt</span> + <span className="text-zinc-300">System</span>{' '}
          joins the main system message (in this order); <span className="text-zinc-300">User</span> /{' '}
          <span className="text-zinc-300">AI</span> is sent as its own message right after the system prompt;{' '}
          <span className="text-zinc-300">In chat</span> slips it between messages at the chosen depth (0 = right
          after the newest message).
        </p>

        <div className="space-y-2">
          {blocks.map((b, i) => {
            const isOpen = expanded.has(b.id);
            const role = b.role;
            return (
              <div
                key={b.id}
                className={cx(
                  'overflow-hidden rounded-2xl border transition',
                  isOpen ? 'border-accent-soft bg-white/[0.05]' : 'border-white/[0.07] bg-white/[0.03]',
                )}
              >
                <div className="flex items-center gap-1 py-1.5 pr-1.5 pl-2">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={b.enabled}
                    aria-label={`Toggle ${b.label}`}
                    onClick={() => updateBlock(b.id, { enabled: !b.enabled })}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
                  >
                    <span
                      className={cx(
                        'grid h-5 w-5 place-items-center rounded-md border transition',
                        b.enabled ? 'gradient-accent border-transparent text-white' : 'border-white/25 text-transparent',
                      )}
                    >
                      <Check size={12} strokeWidth={3} />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleExpanded(b.id)}
                    aria-expanded={isOpen}
                    className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
                  >
                    <span className="shrink-0 text-[10px] tabular-nums text-zinc-600">{i + 1}</span>
                    <span className={cx('min-w-0 flex-1 truncate text-[13.5px] leading-tight', b.enabled ? 'text-zinc-100' : 'text-zinc-500')}>
                      {b.label.trim() || 'Untitled block'}
                    </span>
                  </button>
                  <Pill className={ROLE_CHIP[role]}>{ROLE_LABEL[role]}</Pill>
                  {b.mode === 'chat' && <Pill className="border-amber-400/30 bg-amber-400/10 text-amber-200">@{b.depth}</Pill>}
                  <button
                    type="button"
                    aria-label={`Move ${b.label} up`}
                    title="Move up"
                    disabled={i === 0}
                    onClick={() => moveBlock(b.id, -1)}
                    className="grid h-8 w-7 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-25 disabled:hover:bg-transparent"
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${b.label} down`}
                    title="Move down"
                    disabled={i === blocks.length - 1}
                    onClick={() => moveBlock(b.id, 1)}
                    className="grid h-8 w-7 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-25 disabled:hover:bg-transparent"
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Edit ${b.label}`}
                    onClick={() => toggleExpanded(b.id)}
                    className="grid h-8 w-7 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
                  >
                    <ChevronDown size={15} className={cx('transition', isOpen && 'rotate-180')} />
                  </button>
                </div>

                {isOpen && (
                  <div className="space-y-3.5 border-t border-white/[0.06] px-3 py-3">
                    <Field label="Title">
                      <input
                        className={inputCls}
                        value={b.label}
                        onChange={(e) => updateBlock(b.id, { label: e.target.value })}
                      />
                    </Field>

                    <div>
                      <div className="mb-1.5 text-xs font-medium tracking-wide text-zinc-300">Sent as</div>
                      <Segmented
                        value={role}
                        onChange={(v) => updateBlock(b.id, { role: v })}
                        options={[
                          { value: 'system', label: 'System' },
                          { value: 'user', label: 'User' },
                          { value: 'assistant', label: 'AI' },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 text-xs font-medium tracking-wide text-zinc-300">Placement</div>
                      <Segmented
                        value={b.mode}
                        onChange={(v) => updateBlock(b.id, { mode: v })}
                        options={[
                          { value: 'main', label: 'In prompt' },
                          { value: 'chat', label: 'In chat' },
                        ]}
                      />
                      {b.mode === 'main' ? (
                        <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
                          {role === 'system'
                            ? 'Stacked inside the main system message, in list order.'
                            : `Sent as its own ${ROLE_LABEL[role]} message right after the system prompt, before the chat history.`}
                        </p>
                      ) : (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="text-[11px] text-zinc-400">Depth</span>
                          <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1">
                            <button
                              type="button"
                              aria-label="Smaller depth"
                              onClick={() => updateBlock(b.id, { depth: Math.max(0, b.depth - 1) })}
                              className="grid h-7 w-7 place-items-center rounded-lg text-zinc-300 hover:bg-white/10"
                            >
                              −
                            </button>
                            <NumInput
                              min={0}
                              max={64}
                              ariaLabel="Depth"
                              value={b.depth}
                              onCommit={(v) => updateBlock(b.id, { depth: v })}
                              className="h-7 w-11 rounded-lg border border-white/10 bg-black/25 text-center text-xs text-zinc-100 outline-none focus:border-accent-soft"
                            />
                            <button
                              type="button"
                              aria-label="Larger depth"
                              onClick={() => updateBlock(b.id, { depth: Math.min(64, b.depth + 1) })}
                              className="grid h-7 w-7 place-items-center rounded-lg text-zinc-300 hover:bg-white/10"
                            >
                              +
                            </button>
                          </div>
                          <span className="text-[11px] leading-snug text-zinc-500">
                            {b.depth === 0 ? 'right after the newest message' : `${b.depth} message${b.depth > 1 ? 's' : ''} from the end`}
                          </span>
                        </div>
                      )}
                    </div>

                    <Field label="Prompt text" hint="{{char}} and {{user}} macros work here.">
                      <textarea
                        aria-label={`Prompt text for ${b.label}`}
                        className={`${textareaCls} font-mono text-[12px] leading-relaxed`}
                        rows={5}
                        value={b.content}
                        placeholder="Write the instruction this block adds…"
                        onChange={(e) => updateBlock(b.id, { content: e.target.value })}
                      />
                    </Field>

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => removeBlock(b.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-[11px] text-rose-300/80 hover:text-rose-200"
                      >
                        <Trash2 size={12} /> Remove block
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleExpanded(b.id)}
                        className="rounded-lg px-2 py-1 text-[11px] text-zinc-400 hover:text-white"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <Button variant="soft" size="sm" onClick={addBlock} className="w-full sm:w-auto">
          <Plus size={14} /> Add block
        </Button>
      </Section>

      {/* ---------------- switches ---------------- */}
      <Section
        title="Card sources"
        badge={
          <Pill className="border-white/10 bg-white/[0.05] text-zinc-300">
            {[preset.includeExamples ? 'examples' : null, preset.lorebook ? 'lorebook' : null].filter(Boolean).join(' · ') ||
              'none'}
          </Pill>
        }
        preview="Example dialogue and lorebook scanning"
        open={open.has('switches')}
        onToggle={() => toggleSection('switches')}
      >
        <Toggle
          checked={preset.includeExamples}
          onChange={(v) => upd((p) => ({ ...p, includeExamples: v }))}
          label="Include example dialogue from the card"
          hint="Adds mes_example as <START> scenes after the character definition."
        />
        <div className="h-px bg-white/[0.06]" />
        <Toggle
          checked={preset.lorebook}
          onChange={(v) => upd((p) => ({ ...p, lorebook: v }))}
          label="Scan the character’s lorebook"
          hint="Keyword entries are pulled into the prompt when they appear in recent messages."
        />
      </Section>

      {/* ---------------- author's note ---------------- */}
      <Section
        title="Author’s note"
        badge={
          <Pill
            className={
              note.enabled
                ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
                : 'border-white/10 bg-white/[0.05] text-zinc-400'
            }
          >
            {note.enabled ? `On · depth ${note.depth} · every ${note.interval}` : 'Off'}
          </Pill>
        }
        preview="A private nudge slipped into the chat — tone, mood, a detail to remember"
        open={open.has('note')}
        onToggle={() => toggleSection('note')}
      >
        <Toggle
          checked={note.enabled}
          onChange={(v) => upd((p) => ({ ...p, authorNote: { ...p.authorNote, enabled: v } }))}
          label="Send the author’s note"
          hint="Injected into the chat every N turns (1 = every turn)."
        />
        {note.enabled && (
          <div className="space-y-3">
            <textarea
              aria-label="Author’s note text"
              className={textareaCls}
              rows={3}
              placeholder="e.g. Keep the tension quiet and unspoken. The rain hasn’t let up."
              value={note.content}
              onChange={(e) => upd((p) => ({ ...p, authorNote: { ...p.authorNote, content: e.target.value } }))}
            />
            <div>
              <div className="mb-1.5 text-xs font-medium tracking-wide text-zinc-300">Sent as</div>
              <Segmented
                value={note.role}
                onChange={(v) => upd((p) => ({ ...p, authorNote: { ...p.authorNote, role: v } }))}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'user', label: 'User' },
                  { value: 'assistant', label: 'AI' },
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Depth" hint="Messages from the end (0 = newest)">
                <NumInput
                  min={0}
                  max={64}
                  ariaLabel="Author's note depth"
                  className="w-full"
                  value={note.depth}
                  onCommit={(v) => upd((p) => ({ ...p, authorNote: { ...p.authorNote, depth: v } }))}
                />
              </Field>
              <Field label="Every N turns">
                <NumInput
                  min={1}
                  max={50}
                  ariaLabel="Author's note interval"
                  className="w-full"
                  value={note.interval}
                  onCommit={(v) => upd((p) => ({ ...p, authorNote: { ...p.authorNote, interval: v } }))}
                />
              </Field>
            </div>
          </div>
        )}
      </Section>

      {/* ---------------- post-history ---------------- */}
      <Section
        title="Post-history instruction"
        badge={
          <Pill
            className={
              jail.enabled
                ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
                : 'border-white/10 bg-white/[0.05] text-zinc-400'
            }
          >
            {jail.enabled ? 'On' : 'Off'}
          </Pill>
        }
        preview="The classic SillyTavern jailbreak slot, sent after the newest message"
        open={open.has('post')}
        onToggle={() => toggleSection('post')}
      >
        <Toggle
          checked={jail.enabled}
          onChange={(v) => upd((p) => ({ ...p, jailbreak: { ...p.jailbreak, enabled: v } }))}
          label="Send after the last message"
          hint="Always system role, depth 0 — after the newest message, before the model replies."
        />
        {jail.enabled && (
          <textarea
            aria-label="Post-history instruction"
            className={`${textareaCls} font-mono text-[12px] leading-relaxed`}
            rows={5}
            value={jail.content}
            onChange={(e) => upd((p) => ({ ...p, jailbreak: { ...p.jailbreak, content: e.target.value } }))}
          />
        )}
      </Section>

      {/* ---------------- sampling ---------------- */}
      <Section
        title="Sampling defaults"
        badge={<Pill>T{s.generation.temperature.toFixed(2)}</Pill>}
        preview="Temperature, top-p, tokens and penalties this preset loads"
        open={open.has('sampling')}
        onToggle={() => toggleSection('sampling')}
      >
        <p className="text-[11px] leading-relaxed text-zinc-500">
          Each preset stores its own sampling defaults. Picking a preset keeps your current Generation values —
          use “Load preset values” to apply this preset’s sampling. Current:{' '}
          <span className="text-zinc-300">
            temperature {s.generation.temperature.toFixed(2)} · top-p {s.generation.topP.toFixed(2)} · max{' '}
            {s.generation.maxTokens} tokens · presence {s.generation.presencePenalty.toFixed(2)} · frequency{' '}
            {s.generation.frequencyPenalty.toFixed(2)}
          </span>
          . Fine-tune them in the Generation tab.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="soft"
            size="sm"
            onClick={() => {
              upd((p) => ({ ...p, sampling: { ...s.generation } }));
              toast('Saved the current Generation values as this preset’s defaults.', 'ok');
            }}
          >
            Save current sampling to this preset
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              s.updateGeneration(preset.sampling);
              toast('Generation values reset to this preset’s defaults.', 'info');
            }}
          >
            <RotateCcw size={14} /> Load preset values
          </Button>
        </div>
      </Section>
    </div>
  );
}
