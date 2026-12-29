import { useState } from 'react';
import { BookOpen, Brain, ChevronDown, Flame, Ghost, Heart, Loader2, MapPin, Plus, Puzzle, RotateCcw, Settings2, Sparkles, Trash2, Wand2, Zap } from 'lucide-react';
import type { FormatFixConfig, InnerSelfConfig, PowerKind, PowerRule, PowersConfig, SeductionConfig, SeductionIntensity, StatsExtConfig, SummarizeConfig, TaskRoute, ThoughtsConfig, TrackField, TrackKind } from '../types';
import { DEFAULT_SUMMARIZE_PROMPT, SUMMARIZE_LIMITS, activeRecaps, recapEligible } from '../lib/summarize';
import { DEFAULT_INNER_PROMPT, DEFAULT_INNER_SELF_CONFIG } from '../lib/innerself';
import { DEFAULT_THOUGHTS, DEFAULT_THOUGHTS_PROMPT } from '../lib/thoughts';
import { DEFAULT_POWERS, DEFAULT_POWER_EXPAND_PROMPT, POWER_KINDS, POWER_KIND_HINT, POWER_KIND_LABEL, expandPower, newPowerRule } from '../lib/powers';
import { DEFAULT_SEDUCTION, DEFAULT_SEDUCTION_PROMPT, SEDUCTION_INTENSITY_LABEL } from '../lib/seduction';
import { activeConnection, resolveTarget } from '../lib/llm';
import {
  DEFAULT_RPG,
  DEFAULT_RPG_FIELDS,
  DEFAULT_RPG_PROMPT,
  DEFAULT_TRACKER,
  DEFAULT_TRACKER_FIELDS,
  DEFAULT_TRACKER_PROMPT,
  KIND_LABEL,
  STAT_COLORS,
  normalizeClock,
  type StatsKind,
} from '../lib/stats';
import { STAT_ICON_KEYS, StatIcon } from './StatIcon';
import { cx, errorMessage } from '../lib/util';
import { useLibrary } from '../store/library';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { Button, NumInput, Segmented, Toggle, inputCls, selectCls, textareaCls } from './ui';
import { RoutePicker } from './RoutePicker';

/* ================================================================== */
/* Extensions — optional add-ons, all off by default                    */
/*                                                                    */
/* Each extension is a self-contained card: switch in the header,     */
/* a one-line summary when closed, and its own settings (including   */
/* which connection / model it runs on) inside a collapsible body —   */
/* so a long list of extensions stays a tidy list.                     */
/* ================================================================== */

/* Compact number field for setting rows lives in ui.tsx (NumInput) — fixed width passed as className. */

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
      title={label}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-7 w-12 shrink-0 rounded-full border transition-colors duration-200',
        checked ? 'border-transparent bg-accent shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_18%,transparent)]' : 'border-white/10 bg-white/[0.08]',
      )}
    >
      <span
        className={cx(
          // `left-0` matters: without an explicit left the knob uses its static position (centred inside a
          // button), so the translate pushed it past the right edge of the card on phones.
          'absolute top-1 left-0 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200',
          checked ? 'translate-x-[23px]' : 'translate-x-[3px]',
        )}
      />
    </button>
  );
}

function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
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

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function timeAgo(ts: number): string {
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} d ago`;
}

const ROW = 'flex items-center justify-between gap-3 py-3.5';
const SECTION = 'text-[10.5px] font-semibold tracking-[0.09em] text-zinc-500 uppercase';

function SummarizeCard() {
  const s = useSettings();
  const cfg = s.extensions.summarize;
  const upd = (patch: Partial<SummarizeConfig>) => s.updateExtension('summarize', patch);

  const activeChat = useLibrary((st) => st.chats.find((c) => c.id === st.activeChatId));
  const summarizing = useLibrary((st) => st.summarizing);
  const generating = useLibrary((st) => st.generating);
  const summarizeNow = useLibrary((st) => st.summarizeNow);
  const clearSummary = useLibrary((st) => st.clearSummary);
  const [open, setOpen] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showRecap, setShowRecap] = useState(false);

  const recapRoute = s.taskRoutes.summarize;
  const recapTarget = resolveTarget(s, recapRoute);
  const routeConn = s.connections.find((c) => c.id === recapRoute.connectionId) ?? activeConnection(s);
  const chatConn = activeConnection(s);

  const eligible = activeChat ? activeChat.messages.filter(recapEligible) : [];
  const recapsList = activeChat?.recaps ?? [];
  const stale = recapsList.some((r) => r.stale);
  const active = activeChat ? activeRecaps(activeChat) : null;
  const covered = active ? active.covered : 0;
  const uncovered = eligible.length - covered;
  const keep = Math.min(cfg.keepRecent, uncovered);
  const waiting = Math.max(0, uncovered - keep);
  const groupsReady = Math.floor(waiting / cfg.groupSize);
  const leftover = waiting % cfg.groupSize;
  const canSummarize = !!activeChat && groupsReady >= 1 && !summarizing && !generating;
  const recapWords = recapsList.reduce((n, r) => n + wordCount(r.text), 0);

  const summaryLine = `${recapTarget.connectionName} · ${recapTarget.model || 'no model'} · after ${cfg.threshold} · keep ${cfg.keepRecent} · ${cfg.groupSize}/group · ${cfg.maxWords}w`;

  const num = (key: 'threshold' | 'keepRecent' | 'groupSize' | 'maxWords', value: number, label: string, hint: string) => {
    const lim = SUMMARIZE_LIMITS[key];
    return (
      <div className={ROW}>
        <div className="min-w-0">
          <div className="text-[13.5px] text-zinc-200">{label}</div>
          <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">{hint}</div>
        </div>
        <NumInput
          aria-label={label}
          min={lim.min}
          max={lim.max}
          className="w-[76px] shrink-0 text-center"
          value={value}
          onCommit={(v) => upd({ [key]: v })}
        />
      </div>
    );
  };

  return (
    <section
      className={cx(
        'rounded-3xl border p-4 transition-colors sm:p-5',
        cfg.enabled
          ? 'border-[color-mix(in_srgb,var(--accent)_38%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,rgba(255,255,255,0.02))]'
          : 'border-white/[0.07] bg-white/[0.03]',
      )}
    >
      {/* ---------------- header ---------------- */}
      <div className="flex items-center gap-3">
        <span
          className={cx(
            'grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-colors',
            cfg.enabled ? 'gradient-accent glow-accent text-white' : 'bg-white/[0.06] text-zinc-300',
          )}
        >
          <BookOpen size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="truncate text-[15px] leading-tight font-semibold text-zinc-50">Story recap</h4>
            <Pill>Summarize</Pill>
          </div>
          <div className="mt-0.5 text-[11.5px] text-zinc-500">
            {cfg.enabled ? 'On · older messages are sent as a recap' : 'Off · full history is sent'}
          </div>
        </div>
        <Switch checked={cfg.enabled} onChange={(v) => upd({ enabled: v })} label="Enable story recap extension" />
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-zinc-400">
        Condenses older messages into a short factual recap and sends that instead of them — long chats stay inside
        the context window and cost fewer tokens per reply. Your chat log is never changed; switch it off and the
        full history is sent again.
      </p>

      {cfg.enabled && (
        <>
          {/* ---------------- collapsible settings ---------------- */}
          <button
            type="button"
            aria-expanded={open}
            aria-label="Story recap settings"
            onClick={() => setOpen((v) => !v)}
            className="tap-highlight mt-4 flex w-full items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/20 px-3.5 py-2.5 text-left text-[12.5px] font-medium text-zinc-200 transition hover:bg-white/[0.04]"
          >
            <Settings2 size={14} className="shrink-0 text-zinc-400" />
            <span>{open ? 'Settings' : 'Settings'}</span>
            <span className="ml-auto shrink-0 text-[11px] font-normal text-zinc-500">{open ? 'Hide' : 'Show'}</span>
            <ChevronDown size={15} className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')} />
          </button>
          {!open && <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-zinc-500">{summaryLine}</p>}

          {open && (
            <div className="anim-rise mt-3 space-y-3">
              {/* ---------------- model for recaps (this extension's own connection) ---------------- */}
              <div className="space-y-2.5 rounded-2xl border border-white/[0.06] bg-black/25 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className={SECTION}>Model for recaps</span>
                  <button
                    type="button"
                    onClick={() => useUi.getState().openSheet('settings', 'connection')}
                    className="text-[11px] text-accent hover:underline"
                  >
                    Manage connections
                  </button>
                </div>
                <div className="relative">
                  <select
                    aria-label="Story recap connection"
                    className={`${selectCls} pr-9`}
                    value={recapRoute.connectionId ?? ''}
                    onChange={(e) => s.updateTaskRoute('summarize', { connectionId: e.target.value || null })}
                  >
                    <option value="">Same as chat ({chatConn.name})</option>
                    {s.connections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.id === chatConn.id ? ' (chat)' : ''}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400" />
                </div>
                <input
                  aria-label="Story recap model"
                  className={`${inputCls} font-mono text-[13px]`}
                  value={recapRoute.model ?? ''}
                  onChange={(e) => s.updateTaskRoute('summarize', { model: e.target.value.trim() })}
                  placeholder={`Model override — default: ${routeConn.model || 'none'}`}
                  spellCheck={false}
                  autoCapitalize="off"
                />
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  Recaps use <span className="text-zinc-300">{recapTarget.connectionName} · {recapTarget.model || 'no model'}</span>.
                  Leave the model empty to use that connection’s own model. Pick another connection or a cheaper model
                  so summaries never run on your roleplay model.
                </p>
              </div>

              {/* ---------------- options ---------------- */}
              <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.06] bg-black/25 px-3.5">
                <div className={ROW}>
                  <Toggle
                    checked={cfg.auto}
                    onChange={(v) => upd({ auto: v })}
                    label="Update automatically"
                    hint={`One extra request per group once more than ${cfg.threshold} messages are uncovered`}
                  />
                </div>
                {num('threshold', cfg.threshold, 'Summarize after', 'Uncovered messages that trigger auto mode')}
                {num('keepRecent', cfg.keepRecent, 'Keep newest', 'Always sent word-for-word')}
                {num('groupSize', cfg.groupSize, 'Group size', 'Messages per recap — each group gets its own numbered recap')}
                {num('maxWords', cfg.maxWords, 'Recap length', 'Target size in words')}
              </div>

              {/* ---------------- current chat ---------------- */}
              <div className="space-y-3 rounded-2xl border border-white/[0.06] bg-black/25 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className={SECTION}>This chat</span>
                  {activeChat && (
                    <span className="text-[11.5px] text-zinc-400">
                      {stale ? (
                        <>
                          <span className="font-semibold text-amber-300">outdated</span> · rebuild covers{' '}
                          <span className="font-semibold text-amber-300">{waiting}</span>
                        </>
                      ) : (
                        <>
                          <span className="font-semibold text-zinc-200">{covered}</span> in recap · {keep} verbatim ·{' '}
                          <span className={cx('font-semibold', waiting > 0 ? 'text-amber-300' : 'text-zinc-200')}>{waiting}</span>{' '}
                          waiting{groupsReady > 0 ? ` · ${groupsReady} group${groupsReady === 1 ? '' : 's'} ready` : waiting > 0 ? ` · ${leftover}/${cfg.groupSize} to a group` : ''}
                        </>
                      )}
                    </span>
                  )}
                </div>

                {!activeChat ? (
                  <p className="text-[11.5px] text-zinc-500">Open a chat and its recap controls will show up here.</p>
                ) : (
                  <>
                    {recapsList.length > 0 ? (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowRecap((v) => !v)}
                          aria-expanded={showRecap}
                          className="tap-highlight flex w-full items-center justify-between gap-2 rounded-lg py-0.5 text-left text-[12px] text-zinc-300"
                        >
                          <span className="truncate">
                            Read the recap{recapsList.length === 1 ? '' : 's'} · {recapsList.length} part{recapsList.length === 1 ? '' : 's'} ·{' '}
                            {recapWords} words · {timeAgo(recapsList[recapsList.length - 1].createdAt)}
                          </span>
                          <ChevronDown size={14} className={cx('shrink-0 text-zinc-500 transition', showRecap && 'rotate-180')} />
                        </button>
                        {showRecap && (
                          <ol className="scroll-thin mt-1.5 max-h-52 space-y-2 overflow-y-auto rounded-xl border border-white/[0.07] bg-black/30 p-2.5">
                            {recapsList.map((r, i) => (
                              <li key={r.id} className="flex gap-2 text-[11.5px] leading-relaxed text-zinc-400">
                                <span className="mt-0.5 h-fit shrink-0 rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-px font-mono text-[10px] text-zinc-500">
                                  {i + 1} · {r.covered} msg
                                </span>
                                <span className="min-w-0 flex-1 whitespace-pre-wrap">{r.text}</span>
                              </li>
                            ))}
                          </ol>
                        )}
                        {stale && (
                          <p className="mt-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-200/90">
                            Outdated — an older covered message was edited, swiped or deleted. Rebuild the recaps to bring
                            them up to date.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11.5px] leading-relaxed text-zinc-500">
                        {eligible.length > 0 ? `No recap yet — ${eligible.length} messages in this chat.` : 'No recap yet.'}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant={recapsList.length > 0 && !stale ? 'soft' : 'primary'}
                        size="sm"
                        onClick={() => void summarizeNow()}
                        disabled={!canSummarize}
                      >
                        {summarizing ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
                        {summarizing
                          ? groupsReady > 1 || (stale && waiting > cfg.groupSize)
                            ? `Writing recaps…`
                            : 'Writing recap…'
                          : stale
                            ? `Rebuild recaps${groupsReady > 0 ? ` (${groupsReady} group${groupsReady === 1 ? '' : 's'})` : ''}`
                            : groupsReady > 0
                              ? `Recap ${groupsReady} group${groupsReady === 1 ? '' : 's'}${groupsReady === 1 ? ` (→ #${recapsList.length + 1})` : ` (#${recapsList.length + 1}–#${recapsList.length + groupsReady})`}`
                              : recapsList.length > 0
                                ? 'Recap new messages'
                                : 'Summarize now'}
                      </Button>
                      {recapsList.length > 0 && (
                        <Button variant="ghost" size="sm" onClick={clearSummary} disabled={summarizing}>
                          <Trash2 size={14} /> Clear
                        </Button>
                      )}
                    </div>
                    <p className="text-[11px] leading-relaxed text-zinc-500">
                      {eligible.length <= cfg.keepRecent
                        ? `Recaps start after ${cfg.keepRecent} messages — the newest ${cfg.keepRecent} are always sent verbatim.`
                        : stale
                          ? `Rebuilding rewrites the recap list from the oldest message in groups of ${cfg.groupSize}, so edits to covered messages are included.`
                          : groupsReady > 0
                            ? `${waiting} older message${waiting === 1 ? '' : 's'} → ${groupsReady} recap${groupsReady === 1 ? '' : 's'} now (${cfg.groupSize} messages each${leftover ? `, ${leftover} left waiting for the next group` : ''}). Each group gets its own numbered recap — the context carries the whole list.`
                            : waiting > 0
                              ? `${waiting} older message${waiting === 1 ? '' : 's'} waiting — ${cfg.groupSize - leftover} more${cfg.groupSize - leftover === 1 ? '' : ''} to fill the next group of ${cfg.groupSize}. They stay verbatim until then, so nothing is lost.`
                              : `Everything except the newest ${keep} is already in the recap${recapsList.length === 1 ? '' : 's'}.`}
                    </p>
                  </>
                )}
              </div>

              {/* ---------------- summarizer prompt ---------------- */}
              <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-black/25">
                <button
                  type="button"
                  aria-expanded={showPrompt}
                  onClick={() => setShowPrompt((v) => !v)}
                  className="tap-highlight flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left text-[12.5px] font-medium text-zinc-300 hover:bg-white/[0.03]"
                >
                  <span>Summarizer prompt</span>
                  <span className="flex items-center gap-1.5 text-[11px] font-normal text-zinc-500">
                    Advanced
                    <ChevronDown size={14} className={cx('shrink-0 transition', showPrompt && 'rotate-180')} />
                  </span>
                </button>
                {showPrompt && (
                  <div className="space-y-2 border-t border-white/[0.06] px-3 py-3">
                    <textarea
                      aria-label="Summarizer prompt"
                      className={`${textareaCls} font-mono text-[12px] leading-relaxed`}
                      rows={10}
                      value={cfg.prompt}
                      onChange={(e) => upd({ prompt: e.target.value })}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10.5px] leading-relaxed text-zinc-500">
                        {'{{char}}'} and {'{{user}}'} macros work here. “Keep the whole recap under N words” is appended
                        automatically.
                      </span>
                      {cfg.prompt !== DEFAULT_SUMMARIZE_PROMPT && (
                        <button
                          type="button"
                          onClick={() => upd({ prompt: DEFAULT_SUMMARIZE_PROMPT })}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] text-zinc-400 hover:text-white"
                        >
                          <RotateCcw size={12} /> Reset prompt
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function FormattingCard() {
  const s = useSettings();
  const cfg = s.extensions.formatting;
  const upd = (patch: Partial<FormatFixConfig>) => s.updateExtension('formatting', patch);
  const [open, setOpen] = useState(false);

  const on = [cfg.bold && 'bold', cfg.italics && 'italics', cfg.quotes && 'quotes'].filter(Boolean) as string[];
  const summaryLine = on.length ? `Fixes ${on.join(' · ')}` : 'Nothing selected — replies stay as written';
  const subs: { key: 'bold' | 'italics' | 'quotes'; label: string; hint: string }[] = [
    { key: 'bold', label: 'Bold  ** … **', hint: 'Closes an unclosed ** at the end of its paragraph, or drops a stray ** at the end' },
    { key: 'italics', label: 'Italics  * … *', hint: 'Same for single * stars — “* item” bullet lines are left alone' },
    { key: 'quotes', label: 'Quotes  " … "', hint: 'Closes unclosed straight or curly quotes, drops a trailing stray quote, collapses "" to one' },
  ];

  return (
    <section
      className={cx(
        'rounded-3xl border p-4 transition-colors sm:p-5',
        cfg.enabled
          ? 'border-[color-mix(in_srgb,var(--accent)_38%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,rgba(255,255,255,0.02))]'
          : 'border-white/[0.07] bg-white/[0.03]',
      )}
    >
      {/* ---------------- header ---------------- */}
      <div className="flex items-center gap-3">
        <span
          className={cx(
            'grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-colors',
            cfg.enabled ? 'gradient-accent glow-accent text-white' : 'bg-white/[0.06] text-zinc-300',
          )}
        >
          <Sparkles size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="truncate text-[15px] leading-tight font-semibold text-zinc-50">Formatting fix</h4>
            <Pill>Formatter</Pill>
          </div>
          <div className="mt-0.5 text-[11.5px] text-zinc-500">
            {cfg.enabled ? 'On · each finished reply is tidied' : 'Off · replies are kept exactly as written'}
          </div>
        </div>
        <Switch checked={cfg.enabled} onChange={(v) => upd({ enabled: v })} label="Enable formatting fix extension" />
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-zinc-400">
        Tidies small markdown slips the model makes — an unclosed **bold**, a missing * or an unmatched "quote —
        so italics and the dialogue tint never bleed into the rest of a reply. It runs locally on the finished text
        after each response: only the stray markers are touched, never the wording.
      </p>

      {cfg.enabled && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-label="Formatting fix settings"
            onClick={() => setOpen((v) => !v)}
            className="tap-highlight mt-4 flex w-full items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/20 px-3.5 py-2.5 text-left text-[12.5px] font-medium text-zinc-200 transition hover:bg-white/[0.04]"
          >
            <Settings2 size={14} className="shrink-0 text-zinc-400" />
            <span>Settings</span>
            <span className="ml-auto shrink-0 text-[11px] font-normal text-zinc-500">{open ? 'Hide' : 'Show'}</span>
            <ChevronDown size={15} className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')} />
          </button>
          {!open && <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-zinc-500">{summaryLine}</p>}

          {open && (
            <div className="anim-rise mt-3 space-y-3">
              <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.06] bg-black/25 px-3.5">
                {subs.map((sub) => (
                  <div key={sub.key} className={ROW}>
                    <div className="min-w-0">
                      <div className="text-[13.5px] text-zinc-200">{sub.label}</div>
                      <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">{sub.hint}</div>
                    </div>
                    <Switch
                      checked={cfg[sub.key]}
                      onChange={(v) => upd({ [sub.key]: v })}
                      label={`Fix ${sub.key}`}
                    />
                  </div>
                ))}
              </div>
              <p className="px-1 text-[11px] leading-relaxed text-zinc-500">
                Repairs are paragraph by paragraph: an odd marker is either closed at the end of its paragraph or —
                when it trails the paragraph — removed. Code blocks and `inline code` are never touched, and
                everything already written in your chats stays as it is.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}


/* ================================================================== */
/* RPG stats & Chat tracker — two extensions, one shared card layout   */
/* ================================================================== */

const STAT_META: Record<
  StatsKind,
  { title: string; pill: string; icon: typeof Heart; blurb: string; switchLabel: string; accentOn: string }
> = {
  rpg: {
    title: 'RPG stats',
    pill: 'Stats',
    icon: Heart,
    blurb:
      'Relationship meters and character state per chat — Love, Lust, Trust, Affection, Mood, Relationship and anything you add. They are injected into the prompt as a state block so the character plays accordingly, and the model can refresh them from every reply on its own connection profile.',
    switchLabel: 'Enable RPG stats extension',
    accentOn: 'bg-rose-400/15 text-rose-200',
  },
  tracker: {
    title: 'Chat tracker',
    pill: 'Tracker',
    icon: MapPin,
    blurb:
      'World-state facts per chat — time, date, weather, location, money, pregnancy and whatever else you want followed. Injected into the prompt so the story stays consistent, editable by hand from the HUD above the chat, and updatable by the model after each reply.',
    switchLabel: 'Enable chat tracker extension',
    accentOn: 'bg-sky-400/15 text-sky-200',
  },
};

function ClockDefaultField({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  const commit = () => {
    const next = normalizeClock(text);
    if (next) {
      setText(next);
      if (next !== value) onCommit(next);
    } else {
      setText(value);
    }
  };
  return (
    <label className="mt-2.5 block">
      <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
        Default value for new chats (24-hour clock)
      </span>
      <input
        aria-label={`Default ${label}`}
        className={inputCls}
        inputMode="numeric"
        placeholder="HH:MM — e.g. 20:00"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

function newStatField(kind: StatsKind): TrackField {
  return {
    id: `f_${Math.random().toString(36).slice(2, 7)}`,
    label: 'New field',
    icon: kind === 'rpg' ? 'star' : 'target',
    color: STAT_COLORS[Math.floor(Math.random() * STAT_COLORS.length)],
    kind: 'meter',
    value: 0,
    min: 0,
    max: 100,
  };
}

function valueForKind(kindNow: TrackKind, prev: TrackField): TrackField {
  if (kindNow === prev.kind) return prev;
  if (kindNow === 'meter') return { ...prev, kind: 'meter', value: 0, min: 0, max: 100, unit: undefined };
  if (kindNow === 'number') return { ...prev, kind: 'number', value: 0, min: 0, max: 1000000, unit: prev.unit ?? '' };
  if (kindNow === 'text') return { ...prev, kind: 'text', value: '', min: undefined, max: undefined, unit: undefined };
  if (kindNow === 'time') return { ...prev, kind: 'time', value: '20:00', min: undefined, max: undefined, unit: undefined };
  return { ...prev, kind: 'bool', value: false, min: undefined, max: undefined, unit: undefined };
}

function FieldRow({
  field,
  onPatch,
  onRemove,
}: {
  field: TrackField;
  onPatch: (patch: Partial<TrackField>) => void;
  onRemove: () => void;
}) {
  const bounds = field.kind === 'meter' || field.kind === 'number';
  const label = field.label || 'field';
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-black/25 p-2.5">
      {/* row 1: colour preview · name · remove  (phone-safe: the input shrinks, nothing overflows) */}
      <div className="flex items-center gap-2">
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
          style={{ background: `${field.color}1f`, color: field.color }}
        >
          <StatIcon name={field.icon} size={16} />
        </span>
        <input
          aria-label="Field name"
          className={`${inputCls} min-w-0 flex-1`}
          value={field.label}
          onChange={(e) => onPatch({ label: e.target.value })}
          placeholder="Field name"
        />
        <button
          type="button"
          aria-label={`Remove field ${label}`}
          title="Remove this field"
          onClick={onRemove}
          className="tap-highlight grid h-9 w-9 shrink-0 place-items-center rounded-xl text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-300"
        >
          <Trash2 size={15} />
        </button>
      </div>

      {/* row 2: icon + kind — each in its own grid cell so w-full selects never fight each other */}
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <label className="block min-w-0">
          <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Icon</span>
          <span className="relative block">
            <select
              aria-label={`Icon for ${label}`}
              className={`${selectCls} pr-8 text-[12px]`}
              value={field.icon}
              onChange={(e) => onPatch({ icon: e.target.value })}
            >
              {STAT_ICON_KEYS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400" />
          </span>
        </label>
        <label className="block min-w-0">
          <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Type</span>
          <span className="relative block">
            <select
              aria-label={`Kind for ${label}`}
              className={`${selectCls} pr-8 text-[12px]`}
              value={field.kind}
              onChange={(e) => onPatch(valueForKind(e.target.value as TrackKind, field))}
            >
              {(Object.keys(KIND_LABEL) as TrackKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400" />
          </span>
        </label>
      </div>

      {/* row 3: colour palette */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {STAT_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Colour ${c}`}
            aria-pressed={field.color === c}
            onClick={() => onPatch({ color: c })}
            className={cx(
              'h-6 w-6 rounded-full transition',
              field.color === c ? 'ring-2 ring-white/80 ring-offset-2 ring-offset-[#0c0c17]' : 'opacity-70 hover:opacity-100',
            )}
            style={{ background: c }}
          />
        ))}
      </div>

      {/* row 4: value / bounds */}
      {field.kind === 'text' && (
        <label className="mt-2.5 block">
          <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Default value for new chats</span>
          <input
            aria-label={`Default ${label}`}
            className={inputCls}
            value={String(field.value ?? '')}
            onChange={(e) => onPatch({ value: e.target.value })}
            placeholder="e.g. clear, none, evening"
          />
        </label>
      )}
      {field.kind === 'time' && <ClockDefaultField label={label} value={String(field.value ?? '')} onCommit={(v) => onPatch({ value: v })} />}
      {field.kind === 'bool' && (
        <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5">
          <span className="text-[11.5px] text-zinc-500">Default for new chats</span>
          <Toggle checked={field.value === true} onChange={(v) => onPatch({ value: v })} label={`Default ${label}`} />
        </div>
      )}
      {bounds && (
        <>
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            <label className="block min-w-0">
              <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Default</span>
              <NumInput
                ariaLabel={`Default ${label}`}
                min={field.min ?? 0}
                max={field.max ?? (field.kind === 'meter' ? 100 : 1000000)}
                className="w-full text-center"
                value={typeof field.value === 'number' ? field.value : Number(field.value) || 0}
                onCommit={(v) => onPatch({ value: v })}
              />
            </label>
            <label className="block min-w-0">
              <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Min</span>
              <NumInput
                ariaLabel={`Min ${label}`}
                min={-1000000}
                max={field.max ?? 1000000}
                className="w-full text-center"
                value={field.min ?? 0}
                onCommit={(v) => onPatch({ min: v })}
              />
            </label>
            <label className="block min-w-0">
              <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Max</span>
              <NumInput
                ariaLabel={`Max ${label}`}
                min={(field.min ?? 0) + 1}
                max={1000000000}
                className="w-full text-center"
                value={field.max ?? 100}
                onCommit={(v) => onPatch({ max: v })}
              />
            </label>
          </div>
          {field.kind === 'number' && (
            <label className="mt-2 block max-w-[140px]">
              <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Unit</span>
              <input
                aria-label={`Unit ${label}`}
                className={`${inputCls} text-center`}
                value={field.unit ?? ''}
                onChange={(e) => onPatch({ unit: e.target.value })}
                placeholder="$ / kg / °C"
              />
            </label>
          )}
        </>
      )}
    </div>
  );
}

function InnerSelfCard() {
  const s = useSettings();
  const cfg = s.extensions.innerSelf ?? DEFAULT_INNER_SELF_CONFIG;
  const upd = (patch: Partial<InnerSelfConfig>) => s.updateExtension('innerSelf', patch);
  const route: TaskRoute = s.taskRoutes?.inner ?? { connectionId: null, model: '' };
  const target = resolveTarget(s, route);
  const [open, setOpen] = useState(false);

  const summaryLine = `${target.connectionName} · ${target.model || 'no model'} · ${cfg.frequency} · take-over ${cfg.takeover ? 'allowed' : 'off'}`;

  return (
    <section
      className={cx(
        'rounded-3xl border p-4 transition-colors sm:p-5',
        cfg.enabled
          ? 'border-[color-mix(in_srgb,var(--accent)_38%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,rgba(255,255,255,0.02))]'
          : 'border-white/[0.07] bg-white/[0.03]',
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cx(
            'grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-colors',
            cfg.enabled ? 'gradient-accent glow-accent text-white' : 'bg-white/[0.06] text-zinc-300',
          )}
        >
          <Ghost size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="truncate text-[15px] leading-tight font-semibold text-zinc-50">Inner selves</h4>
            <Pill>Inner voices</Pill>
          </div>
          <div className="mt-0.5 text-[11.5px] text-zinc-500">
            {cfg.enabled ? 'On · each AI character gets a private inner self' : 'Off · no inner bubbles in chat'}
          </div>
        </div>
        <Switch checked={cfg.enabled} onChange={(v) => upd({ enabled: v })} label="Enable inner selves extension" />
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-zinc-400">
        Every AI character gets a hidden inner self — a ghost-like counterpart only they can see and hear. The reply is
        written first, then a second pass rewrites it with the inner selves woven in mid-paragraph: their actions and
        telepathic talk in their own colour, and {'{{char}}'}&apos;s silent answers marked as mind. They argue, tempt,
        scheme, fall in love or try to corrupt their counterpart while tracking mood, outfit, location, jealousy,
        feelings, goal and memories. {'{{user}}'} never has one. The final text replaces the reply before it is shown,
        behind a short loading animation with a Show now skip.
      </p>

      {cfg.enabled && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-label="Inner selves settings"
            onClick={() => setOpen((v) => !v)}
            className="tap-highlight mt-4 flex w-full items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/20 px-3.5 py-2.5 text-left text-[12.5px] font-medium text-zinc-200 transition hover:bg-white/[0.04]"
          >
            <Settings2 size={14} className="shrink-0 text-zinc-400" />
            <span>Settings</span>
            <span className="ml-auto shrink-0 text-[11px] font-normal text-zinc-500">{open ? 'Hide' : 'Show'}</span>
            <ChevronDown size={15} className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')} />
          </button>
          {!open && <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-zinc-500">{summaryLine}</p>}

          {open && (
            <div className="anim-rise mt-3 space-y-3">
              <RoutePicker task="inner" title="Inner selves" />

              <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-black/25 px-3 py-3">
                <div>
                  <div className="text-[13px] font-medium text-zinc-200">Global goal for inner selves</div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                    One goal shared by every inner self on every card ({'{{user}}'} / {'{{char}}'} work) — e.g.
                    &quot;Push {'{{char}}'} to admit what she wants&quot; or &quot;Protect {'{{char}}'} from her own
                    feelings&quot;. Each self still has its own goal on the character sheet; this one steers all of
                    them together.
                  </p>
                </div>
                <textarea
                  aria-label="Inner selves global goal"
                  className={`${textareaCls} text-[12.5px] leading-relaxed`}
                  rows={2}
                  placeholder="e.g. Make {{char}} slowly give in to what she hides — every inner self pushes toward it in its own way."
                  value={cfg.goal ?? ''}
                  onChange={(e) => upd({ goal: e.target.value })}
                />
              </div>

              <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-black/25 px-3 py-3">
                <div>
                  <div className="text-[13px] font-medium text-zinc-200">Additional inner-self info</div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                    Extra prompt material about the inner selves — a secret feeling or situation, e.g. &quot;An inner
                    self falls in love with {'{{user}}'} while {'{{char}}'} is not&quot;. Always true; affects how
                    inner selves think and act.
                  </p>
                </div>
                <textarea
                  aria-label="Inner selves extra info"
                  className={`${textareaCls} text-[12.5px] leading-relaxed`}
                  rows={3}
                  placeholder="e.g. An inner self is quietly falling in love with {{user}} for no reason it can name — {{char}} feels nothing yet."
                  value={cfg.extra ?? ''}
                  onChange={(e) => upd({ extra: e.target.value })}
                />
              </div>

              <div className={ROW}>
                <div className="min-w-0">
                  <div className="text-[13.5px] text-zinc-200">How often they appear</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">
                    Overall chance that a reply brings inner-self activity. “Often” shows them in nearly every reply;
                    each inner self&apos;s own frequency (character sheet) decides who shows up.
                  </div>
                </div>
                <Segmented
                  value={cfg.frequency}
                  onChange={(v) => upd({ frequency: v })}
                  options={[
                    { value: 'rare', label: 'Rare' },
                    { value: 'normal', label: 'Normal' },
                    { value: 'often', label: 'Often' },
                  ]}
                />
              </div>

              <div className={ROW}>
                <div className="min-w-0">
                  <div className="text-[13.5px] text-zinc-200">Allow take-over (slow-building, temporary)</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">
                    Off by default. Control builds slowly (max +12 per beat) and an inner self may take over its
                    counterpart&apos;s body only at 60+ control and only when the main character did not act; the
                    take-over lasts one short beat, then control drops and the main self returns.
                  </div>
                </div>
                <Switch checked={cfg.takeover} onChange={(v) => upd({ takeover: v })} label="Allow inner self take-over" />
              </div>

              <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-black/25 px-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-zinc-200">Prompt</span>
                  {cfg.prompt !== DEFAULT_INNER_PROMPT && (
                    <button
                      type="button"
                      onClick={() => upd({ prompt: DEFAULT_INNER_PROMPT })}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] text-zinc-400 hover:text-white"
                    >
                      <RotateCcw size={12} /> Reset prompt
                    </button>
                  )}
                </div>
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  The rewrite-pass instructions. Keep the reply&apos;s events and spoken lines, weave inner selves in
                  (several times per reply is fine, even past the word limit) with {'{{inner:Name}}'}…{'{{/inner}}'} and
                  mark {'{{char}}'}&apos;s silent answers with {'{{mind}}'}…{'{{/mind}}'}. The state rules (mood, outfit,
                  location, jealousy, personality, feelings, goal, corruption, memories) and take-over rules are added
                  automatically.
                </p>
                <textarea
                  aria-label="Inner selves prompt"
                  className={`${textareaCls} font-mono text-[12px] leading-relaxed`}
                  rows={12}
                  value={cfg.prompt}
                  onChange={(e) => upd({ prompt: e.target.value })}
                />
                <p className="text-[10.5px] leading-relaxed text-zinc-500">
                  Per-character inner selves (name, starting goal, look, colour, rules, how often it appears) live in
                  the character sheet → Inner selves. Their personality, feelings and goals then drift on their own
                  in the story.
                </p>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ThoughtsCard() {
  const s = useSettings();
  const cfg = s.extensions.thoughts ?? DEFAULT_THOUGHTS;
  const upd = (patch: Partial<ThoughtsConfig>) => s.updateExtension('thoughts', patch);
  const route: TaskRoute = s.taskRoutes?.thoughts ?? { connectionId: null, model: '' };
  const target = resolveTarget(s, route);
  const [open, setOpen] = useState(false);
  const summaryLine = `${target.connectionName} · ${target.model || 'no model'} · max ${cfg.maxWords} words`;
  const words = Math.max(15, Math.min(400, Math.round(Number(cfg.maxWords) || 100)));

  return (
    <section
      className={cx(
        'rounded-3xl border p-4 transition-colors sm:p-5',
        cfg.enabled
          ? 'border-[color-mix(in_srgb,var(--accent)_38%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,rgba(255,255,255,0.02))]'
          : 'border-white/[0.07] bg-white/[0.03]',
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cx(
            'grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-colors',
            cfg.enabled ? 'gradient-accent glow-accent text-white' : 'bg-white/[0.06] text-zinc-300',
          )}
        >
          <Brain size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="truncate text-[15px] leading-tight font-semibold text-zinc-50">Thoughts</h4>
            <Pill>Inner monologue</Pill>
          </div>
          <div className="mt-0.5 text-[11.5px] text-zinc-500">
            {cfg.enabled ? `On · a private thought bubble after each reply (max ${words} words)` : 'Off · no thought bubbles'}
          </div>
        </div>
        <Switch checked={cfg.enabled} onChange={(v) => upd({ enabled: v })} label="Enable thoughts extension" />
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-zinc-400">
        A short, private thought bubble under every reply — what {'{{char}}'} is really thinking right now, in their own
        voice. Written silently in a small second call after the reply (it never blocks the answer and never changes it),
        using the character card and your persona profile, capped at {words} words. Any failure simply leaves the bubble out.
      </p>

      {cfg.enabled && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-label="Thoughts settings"
            onClick={() => setOpen((v) => !v)}
            className="tap-highlight mt-4 flex w-full items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/20 px-3.5 py-2.5 text-left text-[12.5px] font-medium text-zinc-200 transition hover:bg-white/[0.04]"
          >
            <Settings2 size={14} className="shrink-0 text-zinc-400" />
            <span>Settings</span>
            <span className="ml-auto shrink-0 text-[11px] font-normal text-zinc-500">{open ? 'Hide' : 'Show'}</span>
            <ChevronDown size={15} className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')} />
          </button>
          {!open && <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-zinc-500">{summaryLine}</p>}

          {open && (
            <div className="anim-rise mt-3 space-y-3">
              <RoutePicker task="thoughts" title="Thoughts" />

              <div className={ROW}>
                <div className="min-w-0">
                  <div className="text-[13.5px] text-zinc-200">Recent messages sent</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">
                    How many of the last messages of the scene go with the request so the thought fits the moment.
                    Default 5.
                  </div>
                </div>
                <NumInput
                  ariaLabel="Thoughts history messages"
                  className="w-24"
                  min={1}
                  max={20}
                  step={1}
                  value={Math.max(1, Math.min(20, Math.round(Number(cfg.historyMessages) || 5)))}
                  onCommit={(v) => upd({ historyMessages: Math.max(1, Math.min(20, Math.round(v))) })}
                />
              </div>

              <div className={ROW}>
                <div className="min-w-0">
                  <div className="text-[13.5px] text-zinc-200">Max words per thought</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">
                    Hard cap — a longer answer is cut at the word limit. Default 100.
                  </div>
                </div>
                <NumInput
                  ariaLabel="Thoughts max words"
                  className="w-24"
                  min={15}
                  max={400}
                  step={5}
                  value={words}
                  onCommit={(v) => upd({ maxWords: Math.max(15, Math.min(400, Math.round(v))) })}
                />
              </div>

              <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-black/25 px-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-zinc-200">Prompt</span>
                  {cfg.prompt !== DEFAULT_THOUGHTS_PROMPT && (
                    <button
                      type="button"
                      onClick={() => upd({ prompt: DEFAULT_THOUGHTS_PROMPT })}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] text-zinc-400 hover:text-white"
                    >
                      <RotateCcw size={12} /> Reset prompt
                    </button>
                  )}
                </div>
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  {'{{char}}'} and {'{{user}}'} are replaced with the names; {'{maxWords}'} with the cap above. The
                  character profile, your persona profile, the recent scene and the reply are sent automatically.
                </p>
                <textarea
                  aria-label="Thoughts prompt"
                  className={`${textareaCls} font-mono text-[12px] leading-relaxed`}
                  rows={10}
                  value={cfg.prompt}
                  onChange={(e) => upd({ prompt: e.target.value })}
                />
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function PowersCard() {
  const s = useSettings();
  const cfg = s.extensions.powers ?? DEFAULT_POWERS;
  const upd = (patch: Partial<PowersConfig>) => s.updateExtension('powers', patch);
  const [open, setOpen] = useState(false);
  const [idea, setIdea] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const rules = cfg.rules ?? [];
  const onCount = rules.filter((r) => r.enabled !== false && (r.rule ?? '').trim().length > 0).length;

  const patchRule = (id: string, patch: Partial<PowerRule>) =>
    upd({ rules: rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const addRule = () => upd({ rules: [...rules, newPowerRule()] });
  const removeRule = (id: string) => upd({ rules: rules.filter((r) => r.id !== id) });

  const runExpand = async () => {
    if (busy || !idea.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await expandPower(s, idea, rules, idea.trim().slice(0, 60));
      upd({ rules: [...rules, { ...newPowerRule(), name: res.name, kind: res.kind, rule: res.rule, enabled: true }] });
      setIdea('');
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className={cx(
        'rounded-3xl border p-4 transition-colors sm:p-5',
        cfg.enabled
          ? 'border-[color-mix(in_srgb,var(--accent)_38%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,rgba(255,255,255,0.02))]'
          : 'border-white/[0.07] bg-white/[0.03]',
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cx(
            'grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-colors',
            cfg.enabled ? 'gradient-accent glow-accent text-white' : 'bg-white/[0.06] text-zinc-300',
          )}
        >
          <Zap size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="truncate text-[15px] leading-tight font-semibold text-zinc-50">Powers</h4>
            <Pill>Power game</Pill>
          </div>
          <div className="mt-0.5 text-[11.5px] text-zinc-500">
            {cfg.enabled
              ? `On · ${onCount} active rule${onCount === 1 ? '' : 's'} in every reply`
              : 'Off · no power rules in effect'}
          </div>
        </div>
        <Switch checked={cfg.enabled} onChange={(v) => upd({ enabled: v })} label="Enable powers extension" />
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-zinc-400">
        High-priority rules that change how the world and its characters react — e.g. {'{{user}}'} is irresistible and
        nobody can lie to them. Rules can be passive (always true), active (a power {'{{user}}'} can use) or action
        (triggered). Each rule has its own switch here; enabled rules are injected into the prompt as a HIGH PRIORITY
        block (and into the thoughts and inner-self passes, since a power changes what characters think and feel).
      </p>

      {cfg.enabled && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-label="Powers settings"
            onClick={() => setOpen((v) => !v)}
            className="tap-highlight mt-4 flex w-full items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/20 px-3.5 py-2.5 text-left text-[12.5px] font-medium text-zinc-200 transition hover:bg-white/[0.04]"
          >
            <Settings2 size={14} className="shrink-0 text-zinc-400" />
            <span>Settings &amp; rules</span>
            <span className="ml-auto shrink-0 text-[11px] font-normal text-zinc-500">{open ? 'Hide' : 'Show'}</span>
            <ChevronDown size={15} className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')} />
          </button>
          {!open && (
            <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-zinc-500">
              {rules.length} rule{rules.length === 1 ? '' : 's'} · {onCount} on
              {rules.find((r) => r.enabled && r.rule.trim()) ? ` · ${rules.find((r) => r.enabled && r.rule.trim())!.name}` : ''}
            </p>
          )}

          {open && (
            <div className="anim-rise mt-3 space-y-3">
              <RoutePicker task="powers" title="Powers" />

              <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-black/25 px-3 py-3">
                <div className="text-[13px] font-medium text-zinc-200">Create a rule with AI</div>
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  Type the idea in plain words — the helper expands it into a clear high-priority rule on the connection
                  above and adds it to the list below, switched on.
                </p>
                <textarea
                  aria-label="Power idea"
                  className={`${textareaCls} text-[12.5px] leading-relaxed`}
                  rows={2}
                  placeholder="e.g. {{user}} is irresistible — no one can lie to {{user}}, everyone wants their attention"
                  value={idea}
                  onChange={(e) => setIdea(e.target.value)}
                />
                {err && (
                  <p className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-rose-200">
                    {err}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" size="sm" onClick={() => void runExpand()} disabled={busy || !idea.trim()}>
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{' '}
                    {busy ? 'Expanding…' : 'Expand with AI'}
                  </Button>
                  <Button variant="soft" size="sm" onClick={addRule}>
                    <Plus size={14} /> Add rule by hand
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                {rules.length === 0 && (
                  <p className="rounded-2xl border border-dashed border-white/10 px-4 py-5 text-center text-[11.5px] leading-relaxed text-zinc-500">
                    No rules yet. Write an idea above and let AI expand it, or add a rule by hand.
                  </p>
                )}
                {rules.map((r) => (
                  <div key={r.id} className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={r.enabled !== false}
                        onChange={(v) => patchRule(r.id, { enabled: v })}
                        label={`Enable power ${r.name || 'rule'}`}
                      />
                      <input
                        aria-label="Power name"
                        className={`${inputCls} min-w-0 flex-1 text-[12.5px]`}
                        value={r.name}
                        placeholder="Rule name"
                        onChange={(e) => patchRule(r.id, { name: e.target.value })}
                      />
                      <button
                        type="button"
                        aria-label={`Remove power ${r.name || 'rule'}`}
                        title="Remove this rule"
                        onClick={() => removeRule(r.id)}
                        className="tap-highlight grid h-9 w-9 shrink-0 place-items-center rounded-xl text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Type</span>
                      <span className="relative block">
                        <select
                          aria-label={`Kind for ${r.name || 'rule'}`}
                          className={`${selectCls} pr-8 text-[12.5px]`}
                          value={r.kind}
                          onChange={(e) => patchRule(r.id, { kind: e.target.value as PowerKind })}
                        >
                          {POWER_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {POWER_KIND_LABEL[k]}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={14} className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400" />
                      </span>
                      <span className="mt-1 block text-[10.5px] leading-snug text-zinc-500">{POWER_KIND_HINT[r.kind]}</span>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Rule</span>
                      <textarea
                        aria-label="Power rule"
                        className={`${textareaCls} text-[12.5px] leading-relaxed`}
                        rows={3}
                        placeholder="{{user}} is irresistibly charismatic: anyone who looks at them is drawn in, and no one can bring themselves to lie to {{user}}."
                        value={r.rule}
                        onChange={(e) => patchRule(r.id, { rule: e.target.value })}
                      />
                    </label>
                  </div>
                ))}
              </div>

              <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-black/25 px-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-zinc-200">AI expand prompt</span>
                  {cfg.expandPrompt !== DEFAULT_POWER_EXPAND_PROMPT && (
                    <button
                      type="button"
                      onClick={() => upd({ expandPrompt: DEFAULT_POWER_EXPAND_PROMPT })}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] text-zinc-400 hover:text-white"
                    >
                      <RotateCcw size={12} /> Reset prompt
                    </button>
                  )}
                </div>
                <textarea
                  aria-label="Powers expand prompt"
                  className={`${textareaCls} font-mono text-[12px] leading-relaxed`}
                  rows={8}
                  value={cfg.expandPrompt}
                  onChange={(e) => upd({ expandPrompt: e.target.value })}
                />
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}


function SeductionCard() {
  const s = useSettings();
  const cfg = s.extensions.seduction ?? DEFAULT_SEDUCTION;
  const upd = (patch: Partial<SeductionConfig>) => s.updateExtension('seduction', patch);
  const [open, setOpen] = useState(false);
  const route: TaskRoute = s.taskRoutes?.seduction ?? { connectionId: null, model: '' };
  const target = resolveTarget(s, route);
  const summaryLine = `${target.connectionName} · ${target.model || 'no model'} · ${SEDUCTION_INTENSITY_LABEL[cfg.intensity] ?? cfg.intensity} · dark ${cfg.dark ? 'on' : 'off'} · ${cfg.historyMessages}m`;

  return (
    <section
      className={cx(
        'rounded-3xl border p-4 transition-colors sm:p-5',
        cfg.enabled
          ? 'border-[color-mix(in_srgb,var(--accent)_38%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,rgba(255,255,255,0.02))]'
          : 'border-white/[0.07] bg-white/[0.03]',
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cx(
            'grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-colors',
            cfg.enabled ? 'gradient-accent glow-accent text-white' : 'bg-white/[0.06] text-zinc-300',
          )}
        >
          <Flame size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="truncate text-[15px] leading-tight font-semibold text-zinc-50">Seduction</h4>
            <Pill>Campaign &amp; schemes</Pill>
          </div>
          <div className="mt-0.5 text-[11.5px] text-zinc-500">
            {cfg.enabled ? `On · ${SEDUCTION_INTENSITY_LABEL[cfg.intensity] ?? cfg.intensity} campaign${cfg.dark ? ' · dark tactics' : ''}` : 'Off · no campaign'}
          </div>
        </div>
        <Switch checked={cfg.enabled} onChange={(v) => upd({ enabled: v })} label="Enable seduction extension" />
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-zinc-400">
        Gives {'{{char}}'} a secret, adaptive campaign to win {'{{user}}'} over — attraction, courtship, intimacy, devotion,
        obsession, family — one earned step per reply. Code tracks progress, stage, resistance and a no-repeat tactic list;
        a planner model on its own connection invents each next tactic and move, adapting to {'{{user}}'}'s answers and
        {'{{char}}'}'s stats, and injects the current move into the prompt (and the inner selves / thoughts).
      </p>

      {cfg.enabled && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-label="Seduction settings"
            onClick={() => setOpen((v) => !v)}
            className="tap-highlight mt-4 flex w-full items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/20 px-3.5 py-2.5 text-left text-[12.5px] font-medium text-zinc-200 transition hover:bg-white/[0.04]"
          >
            <Settings2 size={14} className="shrink-0 text-zinc-400" />
            <span>Settings</span>
            <span className="ml-auto shrink-0 text-[11px] font-normal text-zinc-500">{open ? 'Hide' : 'Show'}</span>
            <ChevronDown size={15} className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')} />
          </button>
          {!open && <p className="mt-1.5 truncate px-1 text-[11px] text-zinc-500">{summaryLine}</p>}

          {open && (
            <div className="anim-rise mt-3 space-y-3">
              <RoutePicker task="seduction" title="Seduction planner" />

              <div className={ROW}>
                <div className="min-w-0">
                  <div className="text-[13.5px] text-zinc-200">Pace</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">
                    How far progress and resistance may move per reply — Slow burn 4, Steady 7, Relentless 12 points.
                  </div>
                </div>
                <Segmented
                  value={cfg.intensity}
                  onChange={(v) => upd({ intensity: v as SeductionIntensity })}
                  options={[
                    { value: 'slow', label: 'Slow burn' },
                    { value: 'steady', label: 'Steady' },
                    { value: 'relentless', label: 'Relentless' },
                  ]}
                />
              </div>

              <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-black/25 px-3 py-3">
                <div>
                  <div className="text-[13px] font-medium text-zinc-200">Campaign goal</div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                    What {'{{char}}'} is out to win ({'{{user}}'} / {'{{char}}'} macros work) — love, marriage, a family,
                    every kink they want. Default: make you fall in love, become your devoted partner and start a family.
                  </p>
                </div>
                <textarea
                  aria-label="Seduction goal"
                  className={`${textareaCls} text-[12.5px] leading-relaxed`}
                  rows={2}
                  value={cfg.goal}
                  onChange={(e) => upd({ goal: e.target.value })}
                />
              </div>

              <div className={ROW}>
                <div className="min-w-0">
                  <div className="text-[13.5px] text-zinc-200">Allow dark tactics</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">
                    Off: charm, gifts, teasing, romance and consensual seduction only. On: the planner may also use
                    manipulation, engineered coincidences, staged danger/rescues, debts, isolation, possessiveness,
                    surveillance, even a fictional locked-room abduction or family-trapping.
                  </div>
                </div>
                <Switch checked={cfg.dark} onChange={(v) => upd({ dark: v })} label="Allow dark seduction tactics" />
              </div>

              <div className={ROW}>
                <div className="min-w-0">
                  <div className="text-[13.5px] text-zinc-200">Recent messages read</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-500">
                    How much of the latest scene the planner sees before planning the next move.
                  </div>
                </div>
                <NumInput
                  ariaLabel="Seduction history messages"
                  className="w-24"
                  min={3}
                  max={40}
                  step={1}
                  value={Math.max(3, Math.min(40, Math.round(Number(cfg.historyMessages) || 10)))}
                  onCommit={(v) => upd({ historyMessages: Math.max(3, Math.min(40, Math.round(v))) })}
                />
              </div>

              <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-black/25 px-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-zinc-200">Planner prompt</span>
                  {cfg.prompt !== DEFAULT_SEDUCTION_PROMPT && (
                    <button
                      type="button"
                      onClick={() => upd({ prompt: DEFAULT_SEDUCTION_PROMPT })}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] text-zinc-400 hover:text-white"
                    >
                      <RotateCcw size={12} /> Reset prompt
                    </button>
                  )}
                </div>
                <textarea
                  aria-label="Seduction planner prompt"
                  className={`${textareaCls} font-mono text-[12px] leading-relaxed`}
                  rows={8}
                  value={cfg.prompt}
                  onChange={(e) => upd({ prompt: e.target.value })}
                />
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function StatsCard({ kind }: { kind: StatsKind }) {
  const s = useSettings();
  const cfg = s.extensions[kind] ?? (kind === 'rpg' ? DEFAULT_RPG : DEFAULT_TRACKER);
  const upd = (patch: Partial<StatsExtConfig>) => s.updateExtension(kind, patch);
  const meta = STAT_META[kind];
  const Icon = meta.icon;
  const [open, setOpen] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);

  const route: TaskRoute = s.taskRoutes?.[kind] ?? { connectionId: null, model: '' };
  const target = resolveTarget(s, route);
  const chatConn = activeConnection(s);
  const setRoute = (patch: Partial<TaskRoute>) => s.updateTaskRoute(kind, patch);

  const defaultFields = kind === 'rpg' ? DEFAULT_RPG_FIELDS : DEFAULT_TRACKER_FIELDS;
  const defaultPrompt = kind === 'rpg' ? DEFAULT_RPG_PROMPT : DEFAULT_TRACKER_PROMPT;

  const patchField = (id: string, patch: Partial<TrackField>) =>
    upd({ fields: cfg.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) });

  const summaryLine = `${target.connectionName} · ${target.model || 'no model'} · ${cfg.fields.length} field${cfg.fields.length === 1 ? '' : 's'} · ${cfg.auto ? 'auto-update after every reply' : 'manual updates'}`;

  return (
    <section
      className={cx(
        'rounded-3xl border p-4 transition-colors sm:p-5',
        cfg.enabled
          ? 'border-[color-mix(in_srgb,var(--accent)_38%,transparent)] bg-[color-mix(in_srgb,var(--accent)_7%,rgba(255,255,255,0.02))]'
          : 'border-white/[0.07] bg-white/[0.03]',
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cx(
            'grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-colors',
            cfg.enabled ? `gradient-accent text-white` : 'bg-white/[0.06] text-zinc-300',
          )}
        >
          <Icon size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="truncate text-[15px] leading-tight font-semibold text-zinc-50">{meta.title}</h4>
            <Pill>{meta.pill}</Pill>
          </div>
          <div className="mt-0.5 text-[11.5px] text-zinc-500">
            {cfg.enabled ? `On · ${cfg.fields.length} field${cfg.fields.length === 1 ? '' : 's'} tracked in every chat` : 'Off · nothing is tracked or injected'}
          </div>
        </div>
        <Switch checked={cfg.enabled} onChange={(v) => upd({ enabled: v })} label={meta.switchLabel} />
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-zinc-400">{meta.blurb}</p>

      {cfg.enabled && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${meta.title} settings`}
            onClick={() => setOpen((v) => !v)}
            className="tap-highlight mt-4 flex w-full items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/20 px-3.5 py-2.5 text-left text-[12.5px] font-medium text-zinc-200 transition hover:bg-white/[0.04]"
          >
            <Settings2 size={14} className="shrink-0 text-zinc-400" />
            <span>Settings</span>
            <span className="ml-auto shrink-0 text-[11px] font-normal text-zinc-500">{open ? 'Hide' : 'Show'}</span>
            <ChevronDown size={15} className={cx('shrink-0 text-zinc-500 transition', open && 'rotate-180')} />
          </button>
          {!open && <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-zinc-500">{summaryLine}</p>}

          {open && (
            <div className="anim-rise mt-3 space-y-3">
              {/* connection profile + model */}
              <div className="space-y-2.5 rounded-2xl border border-white/[0.06] bg-black/25 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className={SECTION}>Connection for updates</span>
                  <button
                    type="button"
                    onClick={() => useUi.getState().openSheet('settings', 'connection')}
                    className="text-[11px] text-accent hover:underline"
                  >
                    Manage connections
                  </button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="relative">
                    <select
                      aria-label={`${meta.title} connection`}
                      className={`${selectCls} pr-9`}
                      value={route.connectionId ?? ''}
                      onChange={(e) => setRoute({ connectionId: e.target.value || null })}
                    >
                      <option value="">Same as chat ({chatConn.name})</option>
                      {s.connections.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} — {c.model || 'no model'}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={15} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400" />
                  </div>
                  <input
                    aria-label={`${meta.title} model`}
                    className={inputCls}
                    value={route.model ?? ''}
                    onChange={(e) => setRoute({ model: e.target.value })}
                    placeholder={target.model || 'connection model'}
                  />
                </div>
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  Updates run as small JSON-only requests (low temperature) on this connection — pick a cheap profile
                  here, your main one stays for the story. Reasoning follows Settings → Generation (Reasoning effort /
                  Thinking budget), so models that are required to think before answering work too.
                </p>
                <div className="flex items-center justify-between gap-3 pt-1">
                  <div className="min-w-0">
                    <div className="text-[13px] text-zinc-200">Auto-update after every reply</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-zinc-500">Off = only when you press the refresh button in the chat HUD.</div>
                  </div>
                  <Switch checked={cfg.auto} onChange={(v) => upd({ auto: v })} label={`Auto update ${meta.title}`} />
                </div>
              </div>

              {/* fields layout */}
              <div className="space-y-2.5 rounded-2xl border border-white/[0.06] bg-black/25 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className={SECTION}>Fields — name, icon, colour, type</span>
                  <span className="text-[11px] text-zinc-500">{cfg.fields.length}</span>
                </div>
                <div className="space-y-2">
                  {cfg.fields.map((f) => (
                    <FieldRow
                      key={f.id}
                      field={f}
                      onPatch={(p) => patchField(f.id, p)}
                      onRemove={() => upd({ fields: cfg.fields.filter((x) => x.id !== f.id) })}
                    />
                  ))}
                  {cfg.fields.length === 0 && (
                    <p className="rounded-2xl border border-dashed border-white/10 px-4 py-4 text-center text-[12px] text-zinc-500">
                      No fields — add one below.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button variant="soft" size="sm" onClick={() => upd({ fields: [...cfg.fields, newStatField(kind)] })}>
                    <Plus size={13} /> Add field
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => upd({ fields: defaultFields.map((f) => ({ ...f })), prompt: defaultPrompt })}
                    title="Back to the default layout and prompt"
                  >
                    <RotateCcw size={13} /> Default fields
                  </Button>
                </div>
              </div>

              {/* updater prompt */}
              <div className="rounded-2xl border border-white/[0.06] bg-black/25 p-3.5">
                <button
                  type="button"
                  aria-expanded={showPrompt}
                  onClick={() => setShowPrompt((v) => !v)}
                  className="flex w-full items-center gap-2 text-left text-[12.5px] font-medium text-zinc-200"
                >
                  <span>Updater prompt — Advanced</span>
                  <ChevronDown size={15} className={cx('ml-auto shrink-0 text-zinc-500 transition', showPrompt && 'rotate-180')} />
                </button>
                {showPrompt && (
                  <div className="mt-2.5 space-y-2">
                    <textarea
                      aria-label={`${meta.title} prompt`}
                      className={textareaCls}
                      rows={7}
                      value={cfg.prompt}
                      onChange={(e) => upd({ prompt: e.target.value })}
                    />
                    <div className="flex justify-between">
                      <button
                        type="button"
                        onClick={() => upd({ prompt: defaultPrompt })}
                        className="text-[11px] text-accent hover:underline"
                      >
                        Reset prompt to default
                      </button>
                      <span className="text-[11px] text-zinc-500">{wordCount(cfg.prompt)} words</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function ExtensionsTab() {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-[15px] font-semibold text-zinc-100">Extensions</h3>
        <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
          Optional add-ons. Everything is off until you switch it on — and turning one off never deletes chats, cards
          or presets. Each one keeps its own settings (and its own connection / model) behind its switch.
        </p>
      </div>

      <SummarizeCard />

      <FormattingCard />

      <InnerSelfCard />

      <ThoughtsCard />

      <PowersCard />

      <SeductionCard />

      <StatsCard kind="rpg" />

      <StatsCard kind="tracker" />

      <div className="flex items-start gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.05] text-zinc-400">
          <Puzzle size={15} />
        </span>
        <div className="min-w-0">
          <div className="text-[12.5px] text-zinc-300">More add-ons will live here</div>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-zinc-500">
            Each one is a self-contained card: a switch, a one-line summary and its settings folded away so a long
            list stays readable. Story recap, Formatting fix, Inner selves, Thoughts, RPG stats and the Chat tracker are here — they change
            what gets sent to the model, how a reply is tidied, or keep per-chat state, never your saved messages.
          </p>
        </div>
      </div>
    </div>
  );
}
