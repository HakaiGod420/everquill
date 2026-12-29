import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Cpu,
  Database,
  Download,
  FileUp,
  Globe,
  Loader2,
  Palette,
  Puzzle,
  RefreshCw,
  RotateCcw,
  ScrollText,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import type { ReasoningEffort, SamplingConfig, Settings, ThemeSettings } from '../types';
import { dbClear } from '../lib/db';
import { buildBackup, fileToAvatarDataUrl, parseBackup } from '../lib/files';
import { DEFAULT_SETTINGS, refreshBuiltinPresets } from '../lib/presets';
import { cx, downloadFile, errorMessage, formatBytes, formatContext } from '../lib/util';
import { useLibrary } from '../store/library';
import { SETTINGS_KEY, migrateConnections, settingsData, useSettings } from '../store/settings';
import { useUi, type SettingsTab } from '../store/ui';
import { ConnectionTab } from './ConnectionTab';
import { ExtensionsTab } from './ExtensionsTab';
import { PromptTab } from './PromptEditor';
import { WorldsTab } from './WorldsTab';
import {
  Avatar,
  Badge,
  Button,
  Field,
  Modal,
  NumInput,
  Segmented,
  Slider,
  Toggle,
  inputCls,
  textareaCls,
} from './ui';
import { pullNow, pushAllLocal, wipeServer } from '../lib/sync';

const MODELS_KEY = 'everquill.models.v1';

/* ================================================================== */
/* Generation                                                          */
/* ================================================================== */

const EFFORTS: { value: ReasoningEffort; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'off', label: 'Off' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const WORD_PRESETS = [300, 450, 600, 900, 1200];
const MIN_WORD_PRESETS = [0, 150, 300, 450];

function chipClass(active: boolean): string {
  return cx(
    'tap-highlight rounded-full border px-2.5 py-1 text-[11px]',
    active ? 'border-accent-soft bg-accent-soft text-white' : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:text-white',
  );
}

function GenerationTab() {
  const s = useSettings();
  const g = s.generation;
  const setG = (patch: Partial<SamplingConfig>) => s.updateGeneration(patch);
  const effort = s.reasoningEffort ?? 'auto';
  const maxWords = Math.max(300, Math.round(Number(s.maxWords) || 600));
  const minWords = Math.max(0, Math.round(Number(s.minWords) || 0));

  const budgets = [4096, 8192, 16384, 32768, 65536, 131072];

  return (
    <div className="space-y-6">
      <div className="space-y-5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <div>
          <div className="mb-1.5 text-sm text-zinc-200">Reasoning effort</div>
          <div role="group" aria-label="Reasoning effort" className="flex flex-wrap gap-1.5">
            {EFFORTS.map((e) => (
              <button
                key={e.value}
                type="button"
                aria-pressed={effort === e.value}
                onClick={() => s.update({ reasoningEffort: e.value })}
                className={chipClass(effort === e.value)}
              >
                {e.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
            How hard thinking models (DeepSeek R1, Claude with thinking, o-series, Gemini thinking…) should think before
            replying. Sent as OpenRouter&apos;s unified <code className="text-zinc-400">reasoning.effort</code> parameter.{' '}
            <span className="text-zinc-400">Auto</span> leaves the model default, <span className="text-zinc-400">Off</span>{' '}
            asks it not to think. Models without reasoning ignore it.
          </p>
        </div>
        <div className="h-px bg-white/[0.06]" />
        <div>
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm text-zinc-200">Thinking budget</span>
            <span className="text-[11px] text-zinc-500">tokens · 0 = model default</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <NumInput
              ariaLabel="Thinking budget"
              className="w-28"
              min={0}
              max={32000}
              step={256}
              value={s.thinkingBudget ?? 0}
              onCommit={(v) => s.update({ thinkingBudget: v })}
            />
            {[0, 1024, 2048, 4096, 8192].map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={(s.thinkingBudget ?? 0) === v}
                onClick={() => s.update({ thinkingBudget: v })}
                className={chipClass((s.thinkingBudget ?? 0) === v)}
              >
                {v === 0 ? 'Default' : v}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
            Optional cap on how many tokens a thinking model may spend thinking before it answers — sent as{' '}
            OpenRouter&apos;s <code className="text-zinc-400">reasoning.max_tokens</code> (ignored when effort is Off).
            OpenRouter allows only one of effort or budget per request, so a budget above 0 replaces the Reasoning
            effort level. Keep it well below Max reply tokens: on most models thinking and the reply share that
            budget. Models without thinking and custom connections ignore it.
          </p>
          {(s.thinkingBudget ?? 0) > 0 && s.reasoningEffort !== 'auto' && s.reasoningEffort !== 'off' && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-amber-200/90">
              Reasoning effort “{s.reasoningEffort}” will not be sent while a budget of {s.thinkingBudget} is set —
              requests carry <code className="text-amber-100/80">reasoning.max_tokens</code> only. Set the budget to 0
              to use the effort level again.
            </p>
          )}
        </div>
        <div className="h-px bg-white/[0.06]" />
        <div>
          <div className="mb-1.5 text-sm text-zinc-200">Max words per reply</div>
          <div className="flex flex-wrap items-center gap-2">
            <NumInput
              ariaLabel="Max words per reply"
              className="w-24"
              min={300}
              max={4000}
              step={50}
              value={maxWords}
              onCommit={(v) => s.update({ maxWords: v })}
            />
            {WORD_PRESETS.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={maxWords === v}
                onClick={() => s.update({ maxWords: v })}
                className={chipClass(maxWords === v)}
              >
                {v}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
            Added to the prompt as an extra rule: {'“keep {{char}}’s reply to at most '}
            {maxWords}
            {' words”'}. Default 600, minimum 300. Pair it with Max reply tokens below — roughly 1 word ≈ 1.4 tokens.
          </p>
        </div>
        <div className="h-px bg-white/[0.06]" />
        <div>
          <div className="mb-1.5 text-sm text-zinc-200">Min words per reply</div>
          <div className="flex flex-wrap items-center gap-2">
            <NumInput
              ariaLabel="Min words per reply"
              className="w-24"
              min={0}
              max={4000}
              step={50}
              value={minWords}
              onCommit={(v) => s.update({ minWords: v })}
            />
            {MIN_WORD_PRESETS.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={minWords === v}
                onClick={() => s.update({ minWords: v })}
                className={chipClass(minWords === v)}
              >
                {v === 0 ? 'Off' : v}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
            {minWords > 0 ? (
              <>
                Adds a floor to the length rule: {'“'}between{' '}
                {Math.max(50, Math.min(minWords, maxWords - 50))} and at most {maxWords} words{'”'}. Leave it at Off for
                the plain max rule.
              </>
            ) : (
              <>Off — the prompt only says {'“'}at most {maxWords} words{'”'}. Set a floor when short replies keep coming back.</>
            )}
            {minWords > 0 && minWords >= maxWords - 50 && (
              <span className="text-amber-200/90">
                {' '}
                Min is too close to max — it is capped at {Math.max(50, maxWords - 50)} words.
              </span>
            )}
          </p>
        </div>
        <div className="h-px bg-white/[0.06]" />
        <div>
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm text-zinc-200">Dialogue share</span>
            <span className="text-[11px] text-zinc-500">how much of a reply is {'{{char}}'} speaking</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <NumInput
              ariaLabel="Dialogue share"
              className="w-24"
              min={0}
              max={100}
              value={s.dialogueShare ?? 50}
              onCommit={(v) => s.update({ dialogueShare: v })}
            />
            <span className="text-[11px] text-zinc-500">%</span>
            {[0, 35, 50, 65, 80].map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={(s.dialogueShare ?? 50) === v}
                onClick={() => s.update({ dialogueShare: v })}
                className={chipClass((s.dialogueShare ?? 50) === v)}
              >
                {v === 0 ? 'Off' : `${v}%`}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
            Injected as a strict voice-balance rule in the main prompt, with a final “count your spoken lines” check
            after the chat history: at least {s.dialogueShare ?? 50}% of each reply’s words must be {'{{char}}'}{' '}
            speaking in double quotes, in several separate lines — narration only frames it.{' '}<span className="text-zinc-400">50%</span> is
            the default; raise it to 65–80% for talkative scenes, set <span className="text-zinc-400">Off</span> to
            drop the rule. Applies to every preset (also custom ones); impersonate and summaries ignore it.
          </p>
        </div>
      </div>

      <div className="space-y-5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <Slider
          label="Temperature"
          value={g.temperature}
          min={0}
          max={2}
          step={0.05}
          onChange={(v) => setG({ temperature: v })}
          format={(v) => v.toFixed(2)}
          hint="Higher = more surprising and expressive. 0.85–1.0 feels right for most roleplay."
        />
        <Slider
          label="Top P"
          value={g.topP}
          min={0.1}
          max={1}
          step={0.01}
          onChange={(v) => setG({ topP: v })}
          format={(v) => v.toFixed(2)}
          hint="Nucleus sampling. Keep near 0.95 unless a model misbehaves."
        />
        <Slider
          label="Presence penalty"
          value={g.presencePenalty}
          min={-2}
          max={2}
          step={0.05}
          onChange={(v) => setG({ presencePenalty: v })}
          format={(v) => v.toFixed(2)}
          hint="Positive values nudge the model toward new topics."
        />
        <Slider
          label="Frequency penalty"
          value={g.frequencyPenalty}
          min={-2}
          max={2}
          step={0.05}
          onChange={(v) => setG({ frequencyPenalty: v })}
          format={(v) => v.toFixed(2)}
          hint="Positive values reduce word-for-word repetition."
        />
      </div>

      <Field label="Max reply tokens" hint="Upper bound on a single reply. 700–1200 covers 2–5 rich paragraphs — thinking models (medium/high reasoning) spend part of this on thinking before they write, so give them 2400+.">
        <div className="flex flex-wrap items-center gap-2">
          <NumInput
            ariaLabel="Max reply tokens"
            className="w-28"
            min={64}
            max={32000}
            step={32}
            value={g.maxTokens}
            onCommit={(v) => setG({ maxTokens: v })}
          />
          {[512, 900, 1400, 2400].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setG({ maxTokens: v })}
              className={cx(
                'tap-highlight rounded-full border px-2.5 py-1 text-[11px]',
                g.maxTokens === v
                  ? 'border-accent-soft bg-accent-soft text-white'
                  : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:text-white',
              )}
            >
              {v}
            </button>
          ))}
        </div>
        {(s.reasoningEffort === 'medium' || s.reasoningEffort === 'high' || (s.thinkingBudget ?? 0) > 0) &&
          g.maxTokens < Math.max(1500, (s.thinkingBudget ?? 0) + 400) && (
            <p className="mt-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-200/90">
              {s.reasoningEffort === 'medium' || s.reasoningEffort === 'high'
                ? `With ${s.reasoningEffort} reasoning`
                : `With a ${s.thinkingBudget}-token thinking budget`}
              , {g.maxTokens} tokens can be used up on thinking before any reply is written — replies may come back
              empty. Raise Max reply tokens (at least {Math.max(2400, (s.thinkingBudget ?? 0) + 600)}), or lower
              Reasoning effort / Thinking budget.
            </p>
          )}
      </Field>

      <Field
        label="Context budget"
        hint="Total tokens sent per request (prompt + reply room). Pick the model’s window or slightly below it to stay cheap."
      >
        <div className="flex flex-wrap items-center gap-2">
          {budgets.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => s.update({ contextTokens: v })}
              className={cx(
                'tap-highlight rounded-full border px-2.5 py-1 text-[11px]',
                s.contextTokens === v
                  ? 'border-accent-soft bg-accent-soft text-white'
                  : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:text-white',
              )}
            >
              {formatContext(v)}
            </button>
          ))}
          <NumInput
            ariaLabel="Context budget"
            className="w-28"
            min={1024}
            max={2000000}
            step={1024}
            value={s.contextTokens}
            onCommit={(v) => s.update({ contextTokens: v })}
          />
        </div>
      </Field>

      <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <Toggle
          checked={s.stream}
          onChange={(v) => s.update({ stream: v })}
          label="Stream replies"
          hint="Show words as they arrive. Turn off if a provider or proxy mishandles streaming."
        />
        <div className="h-px bg-white/[0.06]" />
        <Toggle
          checked={s.enterToSend}
          onChange={(v) => s.update({ enterToSend: v })}
          label="Enter sends the message"
          hint="Desktop only — phones always use the send button. Shift+Enter makes a new line."
        />
        <div className="h-px bg-white/[0.06]" />
        <Toggle
          checked={s.autoScroll}
          onChange={(v) => s.update({ autoScroll: v })}
          label="Follow the story while it streams"
          hint="Keeps the newest text in view unless you scroll up."
        />
      </div>

      <Button
        variant="soft"
        size="sm"
        onClick={() => s.updateGeneration(DEFAULT_SETTINGS.generation)}
      >
        <RotateCcw size={14} /> Reset generation defaults
      </Button>
    </div>
  );
}

/* ================================================================== */
/* Persona                                                             */
/* ================================================================== */

function PersonaTab() {
  const s = useSettings();
  const toast = useUi((st) => st.toast);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const displayName = s.userName.trim() || 'Traveler';

  const pickAvatar = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      s.update({ userAvatar: dataUrl });
      toast('Profile picture updated.', 'ok');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <Avatar
          name={displayName}
          src={s.userAvatar || undefined}
          className="h-16 w-16 rounded-2xl"
          textClass="text-xl"
          title={displayName}
        />
        <div className="min-w-0 flex-1">
          <div className="text-sm text-zinc-200">Your profile picture</div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
            Shown beside your messages as {'{{user}}'} ({displayName}) on phone and desktop. Stored only in this browser.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="soft" size="sm" onClick={() => fileRef.current?.click()} disabled={busy}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              {s.userAvatar ? 'Change picture' : 'Upload picture'}
            </Button>
            {s.userAvatar && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  s.update({ userAvatar: '' });
                  toast('Profile picture removed.', 'info');
                }}
              >
                <Trash2 size={14} /> Remove
              </Button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Upload profile picture"
            onChange={(e) => void pickAvatar(e.target.files?.[0])}
          />
        </div>
      </div>
      <Field label="Your name" hint="Replaces {{user}} everywhere — in prompts, cards, greetings and lorebook entries.">
        <input
          className={inputCls}
          value={s.userName}
          onChange={(e) => s.update({ userName: e.target.value })}
          placeholder="Traveler"
        />
      </Field>
      <Field
        label="Your description"
        hint="Who you are in the story — appearance, role, personality. Sent with every prompt as {{user}}’s persona."
      >
        <textarea
          className={textareaCls}
          rows={6}
          value={s.userDescription}
          onChange={(e) => s.update({ userDescription: e.target.value })}
          placeholder="e.g. A tired cartographer with ink-stained fingers and a habit of asking the wrong questions."
        />
      </Field>
      <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4 text-[11px] leading-relaxed text-zinc-500">
        <div className="mb-1 flex items-center gap-2 text-zinc-300">
          <UserRound size={13} className="text-accent" /> How persona is used
        </div>
        Every new roleplay is written between <span className="text-zinc-300">{'{{char}}'}</span> and{' '}
        <span className="text-zinc-300">{'{{user}}'}</span>. Your description is placed right after the character
        definition so the model knows who it is talking to.
      </div>
    </div>
  );
}

/* ================================================================== */
/* Appearance                                                          */
/* ================================================================== */

const ACCENTS = [
  '#8b5cf6',
  '#6366f1',
  '#3b82f6',
  '#0ea5e9',
  '#06b6d4',
  '#10b981',
  '#84cc16',
  '#f59e0b',
  '#f97316',
  '#ef4444',
  '#f43f5e',
  '#ec4899',
];

function AppearanceTab() {
  const s = useSettings();
  const t = s.theme;
  const setT = (patch: Partial<ThemeSettings>) => s.updateTheme(patch);

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2 text-xs font-medium tracking-wide text-zinc-300">Accent colour</div>
        <div className="flex flex-wrap items-center gap-2">
          {ACCENTS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Accent ${c}`}
              onClick={() => setT({ accent: c })}
              className={cx(
                'tap-highlight h-8 w-8 rounded-full border border-white/20 transition',
                t.accent.toLowerCase() === c.toLowerCase() && 'ring-2 ring-white/80 ring-offset-2 ring-offset-ink-900',
              )}
              style={{ background: c }}
            />
          ))}
          <label
            className="tap-highlight relative grid h-8 w-8 cursor-pointer place-items-center overflow-hidden rounded-full border border-dashed border-white/30 text-[10px] text-zinc-400 hover:text-white"
            title="Custom colour"
          >
            <Palette size={13} />
            <input
              type="color"
              value={t.accent}
              onChange={(e) => setT({ accent: e.target.value })}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              aria-label="Custom accent colour"
            />
          </label>
        </div>
      </div>

      <div className="space-y-5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <Slider
          label="Text size"
          value={t.fontScale}
          min={0.85}
          max={1.3}
          step={0.05}
          onChange={(v) => setT({ fontScale: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <Slider
          label="Ambient glow"
          value={t.glow}
          min={0}
          max={1}
          step={0.05}
          onChange={(v) => setT({ glow: v })}
          format={(v) => `${Math.round(v * 100)}%`}
          hint="How much the aurora background colours bleed through."
        />
        <div>
          <div className="mb-1.5 text-sm text-zinc-200">Message bubble</div>
          <Segmented
            value={t.bubble}
            onChange={(v) => setT({ bubble: v })}
            options={[
              { value: 'glass', label: 'Glass' },
              { value: 'flat', label: 'Flat' },
              { value: 'bordered', label: 'Bordered' },
            ]}
          />
        </div>
        <div>
          <div className="mb-1.5 text-sm text-zinc-200">Reading style</div>
          <Segmented
            value={t.reading === 'messaging' ? 'messaging' : 'roleplay'}
            onChange={(v) => setT({ reading: v })}
            options={[
              { value: 'roleplay', label: 'Roleplay' },
              { value: 'messaging', label: 'Messaging' },
            ]}
          />
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
            Messaging turns the thread into a chat-app view — left bubbles for {'{{char}}'}, right bubbles for you,
            tighter spacing. The quick toggle also sits in the chat header.
          </p>
        </div>
        <div>
          <div className="mb-1.5 text-sm text-zinc-200">Reading column</div>
          <Segmented
            value={t.chatWidth}
            onChange={(v) => setT({ chatWidth: v })}
            options={[
              { value: 'narrow', label: 'Narrow' },
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'wide', label: 'Wide' },
            ]}
          />
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <Toggle
          checked={t.showAvatars}
          onChange={(v) => setT({ showAvatars: v })}
          label="Show avatars beside messages"
          hint="Character and {{user}} pictures, always visible on phone and desktop."
        />
        <div className="h-px bg-white/[0.06]" />
        <Toggle checked={t.showTimestamps} onChange={(v) => setT({ showTimestamps: v })} label="Show message timestamps" />
        <div className="h-px bg-white/[0.06]" />
        <Toggle
          checked={t.showReasoning}
          onChange={(v) => setT({ showReasoning: v })}
          label="Show model reasoning"
          hint="For thinking models — display their scratchpad in a collapsible block."
        />
      </div>

      <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <div className="mb-2 text-[11px] text-zinc-500">Preview</div>
        <div className="rounded-2xl rounded-tl-md px-4 py-3 sm:px-5 bubble-glass">
          <div className="prose-rp">
            <p>
              <em>The lantern light catches the edge of her smile.</em> “You took your time,” she says. “I was starting to
              think the rain had swallowed you whole.”
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================================================================== */
/* Data                                                                */
/* ================================================================== */

function DataTab() {
  const toast = useUi((st) => st.toast);
  const cards = useLibrary((st) => st.cards);
  const chats = useLibrary((st) => st.chats);
  const replaceAll = useLibrary((st) => st.replaceAll);
  const clearAllChats = useLibrary((st) => st.clearAllChats);
  const restorePresets = useSettings((st) => st.restorePresets);

  const [estimate, setEstimate] = useState<{ usage?: number; quota?: number }>({});
  const [confirmChats, setConfirmChats] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const backupRef = useRef<HTMLInputElement>(null);
  const storage = useUi((st) => st.storage);
  const serverMode = storage.mode === 'server';

  const doPull = async () => {
    setSyncBusy(true);
    try {
      await pullNow();
      toast('Synced — pulled anything newer from the server.', 'ok');
    } finally {
      setSyncBusy(false);
    }
  };

  const doPush = async () => {
    setSyncBusy(true);
    try {
      await pushAllLocal();
    } finally {
      setSyncBusy(false);
    }
  };

  const messageCount = chats.reduce((n, c) => n + c.messages.length, 0);

  useEffect(() => {
    const nav = navigator as Navigator & { storage?: { estimate?: () => Promise<{ usage?: number; quota?: number }> } };
    nav.storage
      ?.estimate?.()
      .then((e) => setEstimate({ usage: e.usage, quota: e.quota }))
      .catch(() => {});
  }, [cards.length, chats.length]);

  const exportBackup = () => {
    const st = useSettings.getState();
    const lib = useLibrary.getState();
    const backup = buildBackup(settingsData(st), lib.cards, lib.chats);
    downloadFile(
      `everquill-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(backup, null, 2),
      'application/json',
    );
    toast('Backup downloaded — keep it somewhere safe.', 'ok');
  };

  const importBackup = async (file: File) => {
    try {
      const backup = parseBackup(await file.text());
      const base = DEFAULT_SETTINGS;
      const legacy = backup.settings as Partial<Settings> & Parameters<typeof migrateConnections>[0];
      const merged: Settings = {
        ...base,
        ...legacy,
        // old backups carry the single-endpoint fields (provider / openrouterKey / model …) — convert them
        ...migrateConnections(legacy),
        generation: { ...base.generation, ...(legacy.generation ?? {}) },
        theme: { ...base.theme, ...(legacy.theme ?? {}) },
        extensions: {
          ...base.extensions,
          summarize: { ...base.extensions.summarize, ...(legacy.extensions?.summarize ?? {}) },
          formatting: { ...base.extensions.formatting, ...(legacy.extensions?.formatting ?? {}) },
        },
        presets: refreshBuiltinPresets(legacy.presets, base.presets),
      };
      useSettings.setState(merged);
      await replaceAll(backup.cards, backup.chats);
      toast(`Restored ${backup.cards.length} characters and ${backup.chats.length} chats.`, 'ok');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const wipe = async () => {
    try {
      await wipeServer();
      await Promise.all([dbClear('cards'), dbClear('chats'), dbClear('kv')]);
      localStorage.removeItem(SETTINGS_KEY);
      localStorage.removeItem(MODELS_KEY);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
    location.reload();
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Characters', value: String(cards.length) },
          { label: 'Chats', value: String(chats.length) },
          { label: 'Messages', value: String(messageCount) },
          {
            label: 'Storage',
            value: estimate.usage !== undefined ? formatBytes(estimate.usage) : '—',
          },
        ].map((m) => (
          <div key={m.label} className="rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-3">
            <div className="text-[10px] tracking-wider text-zinc-500 uppercase">{m.label}</div>
            <div className="mt-1 font-display text-xl font-semibold text-white">{m.value}</div>
          </div>
        ))}
      </div>
      <div
        className={cx(
          'space-y-2.5 rounded-2xl border p-4',
          serverMode ? 'border-emerald-400/20 bg-emerald-400/[0.04]' : 'border-white/[0.07] bg-white/[0.03]',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-300">Where data is saved</span>
          <Badge
            className={
              serverMode
                ? storage.state === 'error'
                  ? 'border-rose-400/30 bg-rose-400/10 text-rose-300'
                  : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                : undefined
            }
          >
            {serverMode
              ? storage.state === 'error'
                ? 'Server · sync error'
                : storage.state === 'busy'
                  ? 'Server · syncing…'
                  : 'Project data/ folder'
              : 'This browser only'}
          </Badge>
        </div>
        {serverMode ? (
          <>
            <p className="text-[11px] leading-relaxed text-zinc-500">
              Characters, chats, settings and API keys are stored in the <span className="text-zinc-300">data/</span>{' '}
              folder of the Everquill project on this machine (plain JSON: <code>settings.json</code>,{' '}
              <code>cards.json</code>, <code>chats.json</code>) — like SillyTavern’s data directory. Every device
              that opens this address sees the same library; changes sync automatically both ways.
              {storage.lastSyncAt ? ` Last synced ${new Date(storage.lastSyncAt).toLocaleTimeString()}.` : ''}
            </p>
            {storage.message && <p className="text-[11px] leading-relaxed text-rose-300">{storage.message}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="soft" size="sm" disabled={syncBusy} onClick={() => void doPull()}>
                {syncBusy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Sync now
              </Button>
              <Button variant="ghost" size="sm" disabled={syncBusy} onClick={() => void doPush()}>
                <Upload size={14} /> Send this device’s data to the server
              </Button>
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-500">
              The browser keeps a local copy as a cache. “Send this device’s data” overwrites the server copy with
              what is open here — use it if two devices ever disagreed.
            </p>
          </>
        ) : (
          <p className="text-[11px] leading-relaxed text-zinc-500">
            This page has no server API, so everything is kept in this browser (IndexedDB for characters and chats,
            localStorage for settings). Clearing site data, uninstalling the browser or opening the app at another
            address wipes it — so keep backups. Start Everquill with the bundled server (<code>start.bat</code> or{' '}
            <code>node server.mjs</code>) and open that address on your other devices: then everything is stored in
            the project’s <span className="text-zinc-300">data/</span> folder and shared between them.
          </p>
        )}
      </div>

      <div className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <div className="text-xs font-medium text-zinc-300">Backup & restore</div>
        <div className="flex flex-wrap gap-2">
          <Button variant="soft" size="sm" onClick={exportBackup}>
            <Download size={14} /> Export backup
          </Button>
          <Button variant="soft" size="sm" onClick={() => backupRef.current?.click()}>
            <FileUp size={14} /> Import backup
          </Button>
          <input
            ref={backupRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void importBackup(f);
            }}
          />
        </div>
        <p className="text-[11px] leading-relaxed text-zinc-500">
          A backup file holds every character, chat and setting — including your API key, so store it privately.
          Importing replaces the current library after you confirm in your browser’s download/file dialog.
        </p>
      </div>

      <div className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
        <div className="text-xs font-medium text-zinc-300">Presets</div>
        <Button
          variant="soft"
          size="sm"
          onClick={() => {
            restorePresets();
            toast('Built-in presets restored. Custom presets were kept.', 'ok');
          }}
        >
          <RotateCcw size={14} /> Restore default presets
        </Button>
        <p className="text-[11px] leading-relaxed text-zinc-500">
          Replaces the four built-in presets with fresh copies. Presets you duplicated or created are kept.
        </p>
      </div>

      <div className="space-y-2.5 rounded-2xl border border-rose-500/20 bg-rose-500/[0.04] p-4">
        <div className="text-xs font-medium text-rose-200">Danger zone</div>
        <div className="flex flex-wrap items-center gap-2">
          {confirmChats ? (
            <span className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200">
              Delete all {chats.length} chats? Characters stay.
              <button
                type="button"
                onClick={() => {
                  void clearAllChats().then(() => toast('All chats cleared.', 'ok'));
                  setConfirmChats(false);
                }}
                className="rounded-lg px-2 py-0.5 font-medium hover:bg-rose-500/25"
              >
                Delete chats
              </button>
              <button type="button" onClick={() => setConfirmChats(false)} className="rounded-lg px-2 py-0.5 hover:bg-white/10">
                Cancel
              </button>
            </span>
          ) : (
            <Button variant="soft" size="sm" onClick={() => setConfirmChats(true)}>
              <Trash2 size={14} /> Clear all chats
            </Button>
          )}
          {confirmWipe ? (
            <span className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200">
              Erase characters, chats, keys and settings from this browser?
              <button type="button" onClick={() => void wipe()} className="rounded-lg px-2 py-0.5 font-medium hover:bg-rose-500/25">
                Erase everything
              </button>
              <button type="button" onClick={() => setConfirmWipe(false)} className="rounded-lg px-2 py-0.5 hover:bg-white/10">
                Cancel
              </button>
            </span>
          ) : (
            <Button variant="danger" size="sm" onClick={() => setConfirmWipe(true)}>
              <Trash2 size={14} /> Erase everything
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ================================================================== */
/* Settings modal                                                      */
/* ================================================================== */

const TABS: { id: SettingsTab; label: string; icon: typeof Cpu }[] = [
  { id: 'connection', label: 'Connection', icon: Cpu },
  { id: 'generation', label: 'Generation', icon: SlidersHorizontal },
  { id: 'prompt', label: 'Prompt & rules', icon: ScrollText },
  { id: 'worlds', label: 'Worlds', icon: Globe },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
  { id: 'persona', label: 'Persona', icon: UserRound },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'data', label: 'Data', icon: Database },
];

function TabBody({ tab }: { tab: SettingsTab }): ReactNode {
  switch (tab) {
    case 'connection':
      return <ConnectionTab />;
    case 'generation':
      return <GenerationTab />;
    case 'prompt':
      return <PromptTab />;
    case 'worlds':
      return <WorldsTab />;
    case 'extensions':
      return <ExtensionsTab />;
    case 'persona':
      return <PersonaTab />;
    case 'appearance':
      return <AppearanceTab />;
    case 'data':
      return <DataTab />;
  }
}

export function SettingsSheet() {
  const open = useUi((st) => st.sheet === 'settings');
  const tab = useUi((st) => st.settingsTab);
  const openSheet = useUi((st) => st.openSheet);
  const closeSheet = useUi((st) => st.closeSheet);
  const tabBarRef = useRef<HTMLDivElement>(null);

  // Keep the active tab centred in the sideways-scrolling tab bar (instant — smooth scrolling is
  // a no-op in some webviews and headless browsers, which left the active tab half off-screen).
  useEffect(() => {
    const bar = tabBarRef.current;
    if (!bar || !open) return;
    const el = bar.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
    if (!el) return;
    const b = bar.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    bar.scrollLeft += r.left - b.left - (b.width - r.width) / 2;
  }, [tab, open]);

  return (
    <Modal
      open={open}
      onClose={closeSheet}
      size="xl"
      full
      title="Settings"
      subtitle={
        <>
          <span className="hidden sm:inline">Model, rules, persona, extensions and look — stored on this device</span>
          <span className="sm:hidden">Model, rules, persona and look — stored on this device</span>
        </>
      }
      footer={
        <div className="flex items-center justify-end">
          <Button variant="soft" size="md" onClick={closeSheet}>
            Done
          </Button>
        </div>
      }
    >
      <div className="sticky top-0 z-10 border-b border-white/[0.06] bg-ink-900/90 backdrop-blur-xl">
        <div ref={tabBarRef} className="no-scrollbar flex gap-1 overflow-x-auto px-3 py-2 sm:px-4">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-tab={t.id}
              onClick={() => openSheet('settings', t.id)}
              className={cx(
                'tap-highlight inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap',
                tab === t.id
                  ? 'border-accent-soft bg-accent-soft text-white'
                  : 'border-transparent text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100',
              )}
            >
              <t.icon size={13} className={tab === t.id ? 'text-accent' : ''} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="mx-auto w-full max-w-2xl px-4 py-5 sm:px-6 sm:py-6">
        <TabBody tab={tab} />
      </div>
    </Modal>
  );
}
