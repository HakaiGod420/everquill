import { useEffect, useState, type CSSProperties } from 'react';
import { ChevronDown, Flame, Pencil, RefreshCw, RotateCcw } from 'lucide-react';
import type { Chat, StatsExtConfig, TrackField, TrackValue } from '../types';
import {
  fieldBounds,
  formatTrackValue,
  meterFill,
  normalizeClock,
  trackValue,
  type StatsKind,
} from '../lib/stats';
import { cx } from '../lib/util';
import { useLibrary } from '../store/library';
import { useSettings } from '../store/settings';
import { Button, Modal, NumInput, Toggle, inputCls } from './ui';
import { StatIcon } from './StatIcon';
import { SEDUCTION_STAGE_LABEL } from '../lib/seduction';

/* ================================================================== */
/* Stats HUD — live RPG stats + Chat tracker for the open chat          */
/*                                                                    */
/* Each enabled extension renders a compact card above the messages.   */
/* Values come from the chat (chat.rpg / chat.tracker) falling back to  */
/* the field defaults; the pencil opens the editor, the circular arrow  */
/* asks the extension's connection profile to refresh from the story.   */
/* ================================================================== */

function timeAgo(ts?: number): string {
  if (!ts) return '';
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} d ago`;
}

function PanelHeader({
  kind,
  cfg,
  chat,
  open,
  onToggle,
  onEdit,
}: {
  kind: StatsKind;
  cfg: StatsExtConfig;
  chat: Chat;
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const busy = useLibrary((s) => s.statsBusy[kind]);
  const updateStats = useLibrary((s) => s.updateStats);
  const generating = useLibrary((s) => s.generating);
  const updatedAt = kind === 'rpg' ? chat.rpgUpdatedAt : chat.trackerUpdatedAt;
  const title = kind === 'rpg' ? 'RPG stats' : 'Chat tracker';
  return (
    <div className="flex items-center gap-2">
      <span
        className={cx(
          'grid h-8 w-8 shrink-0 place-items-center rounded-xl',
          kind === 'rpg' ? 'bg-rose-400/15 text-rose-200' : 'bg-sky-400/15 text-sky-200',
        )}
      >
        <StatIcon name={kind === 'rpg' ? 'heart' : 'map-pin'} size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] leading-tight font-semibold text-zinc-100">{title}</div>
        <div className="truncate text-[10.5px] text-zinc-500">
          {cfg.auto ? 'auto-updates after each reply' : 'manual updates'}
          {updatedAt ? ` · updated ${timeAgo(updatedAt)}` : ''}
        </div>
      </div>
      <button
        type="button"
        aria-label={`Update ${title} now`}
        title={`Update ${title} now (uses this extension's connection)`}
        disabled={busy || generating}
        onClick={() => void updateStats(chat.id, kind)}
        className="tap-highlight grid h-8 w-8 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-40"
      >
        <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
      </button>
      <button
        type="button"
        aria-label={`Edit ${title}`}
        title={`Edit ${title}`}
        onClick={onEdit}
        className="tap-highlight grid h-8 w-8 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.09] hover:text-white"
      >
        <Pencil size={13} />
      </button>
      <button
        type="button"
        aria-label={`${open ? 'Collapse' : 'Expand'} ${title}`}
        aria-expanded={open}
        onClick={onToggle}
        className="tap-highlight grid h-8 w-8 place-items-center rounded-xl text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
      >
        <ChevronDown size={16} className={cx('transition', !open && '-rotate-90')} />
      </button>
    </div>
  );
}

function MeterRow({
  field,
  values,
  compact,
}: {
  field: TrackField;
  values?: Record<string, TrackValue> | null;
  compact?: boolean;
}) {
  const v = trackValue(field, values);
  const pct = meterFill(field, v);
  const { max } = fieldBounds(field);
  return (
    <div className={cx(compact ? 'min-w-0' : 'min-w-0')}>
      <div className="flex items-center gap-1.5">
        <StatIcon name={field.icon} size={13} style={{ color: field.color }} />
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-zinc-300">{field.label}</span>
        <span className="shrink-0 font-mono text-[10.5px] text-zinc-400">
          {formatTrackValue(field, v)}
          <span className="text-zinc-600">/{max}</span>
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${field.color}99, ${field.color})`, boxShadow: `0 0 8px ${field.color}66` }}
        />
      </div>
    </div>
  );
}

/** One-line chip used while the panel is collapsed (the pinned strip above the thread). */
function MiniChip({ field, values }: { field: TrackField; values?: Record<string, TrackValue> | null }) {
  const v = trackValue(field, values);
  const pct = field.kind === 'meter' ? meterFill(field, v) : 0;
  return (
    <span
      title={`${field.label}: ${formatTrackValue(field, v)}`}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10.5px]"
      style={{ borderColor: `${field.color}40`, background: `${field.color}14` }}
    >
      <StatIcon name={field.icon} size={11} style={{ color: field.color }} />
      {field.kind === 'meter' ? (
        <>
          <span className="relative h-1 w-6 overflow-hidden rounded-full bg-white/10">
            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${pct}%`, background: field.color }} />
          </span>
          <span className="font-mono text-[10px] text-zinc-100">{formatTrackValue(field, v)}</span>
        </>
      ) : field.kind === 'text' ? (
        <span className="text-zinc-100">
          <span className="text-zinc-500">{field.label} </span>
          {formatTrackValue(field, v)}
        </span>
      ) : (
        <span className="text-zinc-100">
          <span className="text-zinc-500">{field.label} </span>
          {formatTrackValue(field, v)}
        </span>
      )}
    </span>
  );
}

function ValueChip({ field, values }: { field: TrackField; values?: Record<string, TrackValue> | null }) {
  const v = trackValue(field, values);
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px]"
      style={{ borderColor: `${field.color}40`, background: `${field.color}14` }}
    >
      <StatIcon name={field.icon} size={12} style={{ color: field.color }} />
      <span className="shrink-0 text-zinc-400">{field.label}</span>
      <span className="truncate font-medium text-zinc-100">{formatTrackValue(field, v)}</span>
    </span>
  );
}

function StatTile({ field, values }: { field: TrackField; values?: Record<string, TrackValue> | null }) {
  const v = trackValue(field, values);
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-2 py-1.5">
      <span
        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
        style={{ background: `${field.color}1f`, color: field.color }}
      >
        <StatIcon name={field.icon} size={14} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[10px] leading-tight tracking-wide text-zinc-500 uppercase">{field.label}</div>
        <div className="truncate text-[12.5px] leading-tight font-medium text-zinc-100">{formatTrackValue(field, v)}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* editor                                                              */
/* ------------------------------------------------------------------ */

function TimeInput({
  ariaLabel,
  value,
  onCommit,
  className,
}: {
  ariaLabel: string;
  value: string;
  onCommit: (v: string) => void;
  className?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const next = normalizeClock(text);
    if (next && next !== value) onCommit(next);
    else if (!next) setText(value);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      placeholder="HH:MM"
      title="24-hour clock, e.g. 21:45"
      className={
        className ??
        'w-[74px] shrink-0 rounded-xl border border-white/10 bg-white/[0.05] px-2 py-1.5 text-center font-mono text-[13px] text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-[color-mix(in_srgb,var(--accent)_60%,transparent)] focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_14%,transparent)]'
      }
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

function FieldEditor({ field, value, onChange }: { field: TrackField; value: TrackValue; onChange: (v: TrackValue) => void }) {
  if (field.kind === 'time') {
    return (
      <div className="flex items-center gap-2">
        <span
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
          style={{ background: `${field.color}1f`, color: field.color }}
        >
          <StatIcon name={field.icon} size={14} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-zinc-200">{field.label}</span>
        <span className="shrink-0 text-[10.5px] text-zinc-500">24h</span>
        <TimeInput
          ariaLabel={`${field.label} value`}
          value={formatTrackValue(field, value)}
          onCommit={(v) => onChange(v)}
        />
      </div>
    );
  }
  if (field.kind === 'meter') {
    const { min, max } = fieldBounds(field);
    const n = typeof value === 'number' ? value : Number(value) || 0;
    const pct = meterFill(field, n);
    return (
      <div>
        <div className="mb-1 flex items-center gap-2">
          <StatIcon name={field.icon} size={14} style={{ color: field.color }} />
          <span className="min-w-0 flex-1 truncate text-[12.5px] text-zinc-200">{field.label}</span>
          <NumInput
            ariaLabel={`${field.label} value`}
            min={min}
            max={max}
            className="w-[58px] shrink-0 text-center"
            value={n}
            onCommit={(v) => onChange(v)}
          />
          <span className="shrink-0 text-[11px] text-zinc-500">/{max}</span>
        </div>
        <input
          type="range"
          aria-label={`${field.label} slider`}
          className="range-accent"
          min={min}
          max={max}
          step={1}
          value={Math.max(min, Math.min(max, Math.round(n)))}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{ '--fill': `${pct}%`, '--accent': field.color } as CSSProperties}
        />
      </div>
    );
  }
  if (field.kind === 'number') {
    const { min, max } = fieldBounds(field);
    const n = typeof value === 'number' ? value : Number(value) || 0;
    return (
      <div className="flex items-center gap-2">
        <span
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
          style={{ background: `${field.color}1f`, color: field.color }}
        >
          <StatIcon name={field.icon} size={14} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-zinc-200">{field.label}</span>
        {field.unit && <span className="shrink-0 text-[12px] text-zinc-500">{field.unit}</span>}
        <NumInput
          ariaLabel={`${field.label} value`}
          min={min}
          max={max}
          className="w-[86px] shrink-0 text-center"
          value={n}
          onCommit={(v) => onChange(v)}
        />
      </div>
    );
  }
  if (field.kind === 'bool') {
    return (
      <div className="flex items-center gap-2">
        <StatIcon name={field.icon} size={14} style={{ color: field.color }} />
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-zinc-200">{field.label}</span>
        <Toggle checked={value === true} onChange={(v) => onChange(v)} label={field.label} />
      </div>
    );
  }
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5 text-[11.5px] text-zinc-400">
        <StatIcon name={field.icon} size={13} style={{ color: field.color }} />
        {field.label}
      </div>
      <input
        aria-label={`${field.label} value`}
        className={inputCls}
        value={String(value ?? '')}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function StatsEditModal({
  kind,
  chat,
  cfg,
  open,
  onClose,
}: {
  kind: StatsKind;
  chat: Chat;
  cfg: StatsExtConfig;
  open: boolean;
  onClose: () => void;
}) {
  const setStatValue = useLibrary((s) => s.setStatValue);
  const resetStats = useLibrary((s) => s.resetStats);
  const updateStats = useLibrary((s) => s.updateStats);
  const busy = useLibrary((s) => s.statsBusy[kind]);
  const values = chat[kind];
  const title = kind === 'rpg' ? 'Edit RPG stats' : 'Edit tracker';
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle="Values belong to this chat — drag a meter or type a value, then Done. The model updates them on its own when the story justifies it."
      size="md"
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="soft" size="sm" onClick={() => resetStats(chat.id, kind)} title="Back to the field defaults">
            <RotateCcw size={13} /> Reset
          </Button>
          <Button variant="soft" size="sm" onClick={() => void updateStats(chat.id, kind)} disabled={busy}>
            <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> {busy ? 'Updating…' : 'Update now'}
          </Button>
          <div className="ml-auto">
            <Button variant="primary" size="md" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {cfg.fields.map((f) => (
          <FieldEditor
            key={f.id}
            field={f}
            value={trackValue(f, values)}
            onChange={(v) => setStatValue(chat.id, kind, f.id, v)}
          />
        ))}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* HUD                                                                 */
/* ------------------------------------------------------------------ */

function StatPanel({ kind, chat, cfg }: { kind: StatsKind; chat: Chat; cfg: StatsExtConfig }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const values = chat[kind];
  const meters = cfg.fields.filter((f) => f.kind === 'meter');
  const texts = cfg.fields.filter((f) => f.kind === 'text' || f.kind === 'bool' || f.kind === 'time');
  const numbers = cfg.fields.filter((f) => f.kind === 'number');
  const tiles = [...numbers, ...texts];

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 backdrop-blur-xl sm:px-4">
      <PanelHeader kind={kind} cfg={cfg} chat={chat} open={open} onToggle={() => setOpen((v) => !v)} onEdit={() => setEditing(true)} />
      {!open && cfg.fields.length > 0 && (
        <div className="no-scrollbar -mx-1 mt-2 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
          {cfg.fields.map((f) => (
            <MiniChip key={f.id} field={f} values={values} />
          ))}
        </div>
      )}
      {open && (
        <div className="anim-rise mt-2.5 space-y-2.5">
          {meters.length > 0 && (
            <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
              {meters.map((f) => (
                <MeterRow key={f.id} field={f} values={values} compact />
              ))}
            </div>
          )}
          {tiles.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {tiles.map((f) => (
                <StatTile key={f.id} field={f} values={values} />
              ))}
            </div>
          )}
        </div>
      )}
      <StatsEditModal kind={kind} chat={chat} cfg={cfg} open={editing} onClose={() => setEditing(false)} />
    </section>
  );
}


/** Compact live view of the Seduction extension's campaign for the open chat. */
function SchemeHud() {
  const chat = useLibrary((s) => s.chats.find((c) => c.id === s.activeChatId));
  const cfg = useSettings((s) => s.extensions.seduction);
  if (!chat || !cfg?.enabled) return null;
  const scheme = chat.scheme;
  if (!scheme) return null;
  return (
    <section
      data-testid="scheme-hud"
      className="rounded-2xl border border-rose-300/15 bg-rose-400/[0.04] px-3 py-2.5 backdrop-blur-xl sm:px-4"
    >
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-rose-400/15 text-rose-200">
          <Flame size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[12.5px] leading-tight font-semibold text-zinc-100">
              Seduction · {SEDUCTION_STAGE_LABEL[scheme.stage] ?? scheme.stage}
            </span>
            <span className="shrink-0 font-mono text-[10.5px] text-zinc-400">{scheme.progress}/100</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-rose-400/70 to-rose-300 transition-[width] duration-500"
              style={{ width: `${Math.max(0, Math.min(100, scheme.progress))}%` }}
            />
          </div>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
        {scheme.tactic?.name && (
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-zinc-200">{scheme.tactic.name}</span>
        )}
        <span>resistance {scheme.resistance}</span>
        {cfg.dark && <span>· dark</span>}
      </div>
    </section>
  );
}

/** Rendered at the top of the chat thread; hidden when both extensions are off. */
export function StatsHud() {
  const chat = useLibrary((s) => s.chats.find((c) => c.id === s.activeChatId));
  const settings = useSettings();
  const rpg = settings.extensions.rpg;
  const tracker = settings.extensions.tracker;
  if (!chat) return null;
  const showRpg = !!rpg?.enabled && rpg.fields.length > 0;
  const showTracker = !!tracker?.enabled && tracker.fields.length > 0;
  const showScheme = !!settings.extensions.seduction?.enabled;
  if (!showRpg && !showTracker && !showScheme) return null;
  return (
    <div className="space-y-2" data-testid="stats-hud">
      {showScheme && <SchemeHud />}
      {showTracker && <StatPanel kind="tracker" chat={chat} cfg={tracker!} />}
      {showRpg && <StatPanel kind="rpg" chat={chat} cfg={rpg!} />}
    </div>
  );
}

/** Unused export kept for the extension card summary of all values in a chat. */
export function summarizeValues(cfg: StatsExtConfig, values?: Record<string, TrackValue> | null): string {
  return cfg.fields
    .slice(0, 3)
    .map((f) => `${f.label} ${formatTrackValue(f, trackValue(f, values))}`)
    .join(' · ');
}

export { ValueChip };
