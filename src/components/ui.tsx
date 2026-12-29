import { useEffect, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cx } from '../lib/util';
import { useUi } from '../store/ui';

/* ------------------------------------------------------------------ */
/* class presets                                                       */
/* ------------------------------------------------------------------ */

export const inputCls =
  'w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition focus:border-[color-mix(in_srgb,var(--accent)_60%,transparent)] focus:bg-white/[0.07] focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_14%,transparent)] disabled:opacity-50';

export const textareaCls = `${inputCls} resize-y leading-relaxed scroll-thin`;

export const selectCls =
  'w-full appearance-none rounded-xl border border-white/10 bg-ink-800 px-3 py-2 text-sm text-zinc-100 outline-none transition focus:border-[color-mix(in_srgb,var(--accent)_60%,transparent)]';

/* ------------------------------------------------------------------ */
/* number input that can be cleared and retyped                        */
/* ------------------------------------------------------------------ */

const numBase = inputCls.replace('w-full ', '');

/**
 * Number field you can actually empty and retype ("delete all text … 5000"): while focused it keeps a
 * draft string, selects its value on focus, and commits the clamped number on blur or Enter — instead of
 * clamping on every keystroke (which made "5000" impossible when the minimum is 64 or the max is 4000).
 */
export function NumInput({
  value,
  onCommit,
  min,
  max,
  ariaLabel,
  className,
  placeholder,
}: {
  value: number;
  onCommit: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  ariaLabel?: string;
  className?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const commit = (text: string) => {
    const cleaned = text.replace(/[\s,]/g, '');
    const n = Number(cleaned);
    if (cleaned === '' || !Number.isFinite(n)) {
      setDraft(String(value));
      return;
    }
    const next = Math.max(min, Math.min(max, Math.round(n)));
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <input
      // A text input with inputMode="numeric" (not type="number"): number inputs ignore select() on focus and
      // refuse partial text, so you couldn't tap, overwrite everything and type "5000". We clamp on commit.
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      aria-label={ariaLabel}
      placeholder={placeholder}
      className={cx(numBase, 'tabular-nums', className ?? 'w-full')}
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        setFocused(false);
        commit(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* avatar                                                              */
/* ------------------------------------------------------------------ */

export function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function avatarGradient(name: string): string {
  const h = hashString(name || '?') % 360;
  const h2 = (h + 48) % 360;
  return `linear-gradient(140deg, hsl(${h} 55% 32%), hsl(${h2} 55% 16%) 70%, hsl(${(h2 + 40) % 360} 50% 24%))`;
}

export function Avatar({
  name,
  src,
  className,
  textClass = 'text-base',
  title,
  enlarge = true,
}: {
  name: string;
  src?: string;
  className?: string;
  textClass?: string;
  title?: string;
  /** Click / tap opens the enlarged picture viewer. */
  enlarge?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  const showImg = !!src && !failed;
  const boxCls = cx(
    'relative grid shrink-0 select-none place-items-center overflow-hidden rounded-2xl',
    showImg && 'bg-ink-700',
    className,
  );
  const boxStyle = showImg ? undefined : { background: avatarGradient(name) };
  const content = showImg ? (
    <img
      src={src}
      alt={name}
      loading="lazy"
      draggable={false}
      className="h-full w-full object-cover"
      onError={() => setFailed(true)}
    />
  ) : (
    <span className={cx('font-display font-semibold text-white/90', textClass)}>{initial}</span>
  );

  if (!enlarge) {
    return (
      <div title={title} className={boxCls} style={boxStyle}>
        {content}
      </div>
    );
  }

  const open = () => useUi.getState().openLightbox({ name, src: showImg ? src : undefined });
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={`View ${name}’s picture enlarged`}
      title={title ?? `${name} — tap to enlarge`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        open();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          open();
        }
      }}
      className={cx(boxCls, 'cursor-zoom-in transition-transform duration-150 active:scale-95')}
      style={boxStyle}
    >
      {content}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* buttons                                                             */
/* ------------------------------------------------------------------ */

type ButtonVariant = 'primary' | 'soft' | 'ghost' | 'outline' | 'danger';
type ButtonSize = 'xs' | 'sm' | 'md';

const BTN_VARIANT: Record<ButtonVariant, string> = {
  primary: 'gradient-accent text-white glow-accent hover:brightness-110',
  soft: 'bg-white/[0.07] text-zinc-100 border border-white/10 hover:bg-white/[0.12]',
  ghost: 'text-zinc-300 hover:bg-white/[0.07] hover:text-white',
  outline: 'border border-white/15 text-zinc-200 hover:bg-white/[0.05] hover:text-white',
  danger: 'border border-rose-500/25 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20',
};

const BTN_SIZE: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-[11px] gap-1 rounded-lg',
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-xl',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
};

export function Button({
  variant = 'soft',
  size = 'md',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button
      type="button"
      className={cx(
        'tap-highlight inline-flex shrink-0 items-center justify-center font-medium disabled:cursor-not-allowed disabled:opacity-40',
        BTN_VARIANT[variant],
        BTN_SIZE[size],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconButton({
  label,
  children,
  active,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      title={rest.title ?? label}
      aria-label={label}
      className={cx(
        'tap-highlight inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10 hover:text-white disabled:opacity-40 disabled:hover:bg-transparent',
        active && 'bg-accent-soft text-white',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* form controls                                                       */
/* ------------------------------------------------------------------ */

export function Field({
  label,
  hint,
  children,
  className,
  right,
}: {
  label?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  right?: ReactNode;
}) {
  return (
    <label className={cx('block', className)}>
      {(label || right) && (
        <span className="mb-1.5 flex items-center justify-between gap-2">
          {label && <span className="text-xs font-medium tracking-wide text-zinc-300">{label}</span>}
          {right}
        </span>
      )}
      {children}
      {hint && <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500">{hint}</span>}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 text-left"
    >
      {label && (
        <span className="min-w-0">
          <span className="block text-sm text-zinc-200">{label}</span>
          {hint && <span className="mt-0.5 block text-xs leading-relaxed text-zinc-500">{hint}</span>}
        </span>
      )}
      <span
        className={cx(
          'relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200',
          checked ? 'bg-accent' : 'bg-white/10',
        )}
      >
        <span
          className={cx(
            'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200',
            checked ? 'translate-x-[22px]' : 'translate-x-0.5',
          )}
        />
      </span>
    </button>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  hint?: string;
}) {
  const pct = max === min ? 0 : ((value - min) / (max - min)) * 100;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <span className="text-sm text-zinc-200">{label}</span>
        <span className="font-mono text-xs text-zinc-400">{format ? format(value) : value}</span>
      </div>
      <input
        type="range"
        className="range-accent"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--fill': `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties}
      />
      {hint && <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">{hint}</p>}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cx('inline-flex rounded-xl border border-white/[0.07] bg-white/[0.04] p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            'tap-highlight rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap',
            value === o.value ? 'gradient-accent text-white shadow' : 'text-zinc-400 hover:text-zinc-100',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* modal                                                               */
/* ------------------------------------------------------------------ */

const MODAL_SIZE = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
  '2xl': 'sm:max-w-5xl',
} as const;

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'lg',
  full = false,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof MODAL_SIZE;
  /** Full-height on phones (settings, character sheet). */
  full?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // The enlarged-picture viewer can sit on top of a sheet; Escape closes that first, not this modal.
      if (useUi.getState().lightbox) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  // Portal to <body>: a `position: fixed` modal inside a panel with backdrop-filter (the stats HUD uses
  // backdrop-blur-xl) would otherwise be contained by that ancestor and clipped to the panel on phones.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="anim-fade absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        className={cx(
          'anim-sheet glass-strong relative flex w-full flex-col overflow-hidden rounded-t-3xl shadow-2xl sm:rounded-3xl',
          full ? 'h-[100dvh] sm:h-auto sm:max-h-[90dvh]' : 'max-h-[92dvh] sm:max-h-[86dvh]',
          MODAL_SIZE[size],
        )}
      >
        {(title || subtitle) && (
          <div className="safe-top flex items-start gap-3 border-b border-white/[0.07] px-4 pt-5 pb-3 sm:px-5 sm:py-4">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg leading-tight font-semibold tracking-tight text-white">{title}</h2>
              {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
            </div>
            <button
              type="button"
              aria-label="Close"
              title="Close"
              onClick={onClose}
              className="tap-highlight -mt-1 -mr-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-zinc-300 transition hover:bg-white/10 hover:text-white active:bg-white/15 sm:mt-0 sm:-mr-2 sm:h-9 sm:w-9"
            >
              <X size={19} />
            </button>
          </div>
        )}
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer && <div className="safe-bottom border-t border-white/[0.07] bg-black/20 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* misc                                                                */
/* ------------------------------------------------------------------ */

export function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1.5 py-1.5">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400"
          style={{ animationDelay: `${i * 0.14}s`, animationDuration: '0.9s' }}
        />
      ))}
    </span>
  );
}

export function Divider({ className }: { className?: string }) {
  return <div className={cx('h-px w-full bg-white/[0.07]', className)} />;
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium tracking-wide text-zinc-300',
        className,
      )}
    >
      {children}
    </span>
  );
}
