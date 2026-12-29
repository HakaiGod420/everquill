import { useEffect, useMemo, useState } from 'react';
import { Flame, Orbit, Sparkles } from 'lucide-react';
import type { SparkMedia, SparkSkin } from '../../types';
import { cx } from '../../lib/util';
import { photoEmoji, sparkHash, voiceWave } from '../../lib/spark';

/* ------------------------------------------------------------------ */
/* Spark look & feel helpers (shared by the dating-app mode screens)    */
/* ------------------------------------------------------------------ */

export const SKIN_GRADIENT: Record<SparkSkin, string> = {
  spark: 'linear-gradient(135deg,#ff4d6d 0%,#ff7a45 55%,#ffb347 100%)',
  mirror: 'linear-gradient(135deg,#7c3aed 0%,#c084fc 48%,#f6c76b 100%)',
  holo: 'linear-gradient(135deg,#06b6d4 0%,#6366f1 55%,#a855f7 100%)',
};

export const SKIN_SOFT: Record<SparkSkin, string> = {
  spark: 'rgba(255,77,109,.16)',
  mirror: 'rgba(192,132,252,.16)',
  holo: 'rgba(56,189,248,.16)',
};

export const SKIN_TEXT: Record<SparkSkin, string> = {
  spark: '#ff9a9e',
  mirror: '#d8b4fe',
  holo: '#7dd3fc',
};

/** Icon used for each dating-app skin (lucide, so it renders the same everywhere). */
export function SkinGlyph({ skin, size = 16, className }: { skin: SparkSkin; size?: number; className?: string }) {
  if (skin === 'mirror') return <Sparkles size={size} className={className} />;
  if (skin === 'holo') return <Orbit size={size} className={className} />;
  return <Flame size={size} className={className} />;
}

/** Big rounded "photo" block for a profile: the card's picture, or a gradient with its initial. */
export function SparkPhoto({
  name,
  src,
  skin,
  className,
  textClass = 'text-5xl',
}: {
  name: string;
  src?: string;
  skin: SparkSkin;
  className?: string;
  textClass?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  if (src && !failed) {
    return (
      <div className={cx('relative overflow-hidden bg-black/40', className)}>
        <img src={src} alt={name} draggable={false} className="h-full w-full object-cover" onError={() => setFailed(true)} />
      </div>
    );
  }
  return (
    <div
      className={cx('relative grid place-items-center overflow-hidden', className)}
      style={{ background: `linear-gradient(150deg, hsl(${(sparkHash(name) % 360)} 45% 26%), hsl(${(sparkHash(name) % 360 + 50) % 360} 55% 14%) 70%, #0c0c16)` }}
    >
      <span className={cx('font-display font-semibold text-white/85', textClass)}>{initial}</span>
      <span className="pointer-events-none absolute right-2.5 bottom-2.5 text-white/60" aria-hidden>
        <SkinGlyph skin={skin} size={16} />
      </span>
    </div>
  );
}

/**
 * A pretend photo bubble: CSS gradient snapshot with an emoji motif, the full description of what it shows,
 * and the caption. Tapping it opens the full-screen viewer (when onOpen is passed).
 */
export function SparkPhotoBubble({
  media,
  mine,
  big,
  onOpen,
}: {
  media: SparkMedia;
  mine?: boolean;
  /** Viewer mode: wider, taller visual and larger text. */
  big?: boolean;
  /** Opens the viewer with the full description. */
  onOpen?: (media: SparkMedia) => void;
}) {
  const of = (media.of || 'a photo').trim();
  const emoji = photoEmoji(of);
  const hue = sparkHash(of) % 360;
  const hue2 = (hue + 55) % 360;
  const visual = (
    <div
      className={cx('relative grid place-items-center', big ? 'h-72' : 'h-44')}
      role="img"
      aria-label={`Imagined photo: ${of}`}
      title={of}
      style={{
        background: `radial-gradient(circle at 28% 22%, hsl(${hue} 75% 64% / .9), transparent 58%), radial-gradient(circle at 82% 86%, hsl(${hue2} 75% 52% / .85), transparent 55%), linear-gradient(150deg, hsl(${hue} 45% 22%), hsl(${hue2} 50% 11%))`,
      }}
    >
      <span className={cx('drop-shadow-[0_8px_20px_rgba(0,0,0,.5)] select-none', big ? 'text-[96px]' : 'text-[62px]')}>{emoji}</span>
      <span className="absolute top-2 right-2 rounded-full bg-black/40 px-2 py-0.5 text-[9px] font-medium tracking-wider text-white/80 uppercase backdrop-blur">
        imagined
      </span>
    </div>
  );
  return (
    <div
      className={cx(
        'overflow-hidden rounded-[20px] border bg-[#14141f]',
        mine ? 'border-white/25' : 'border-white/10',
        big ? 'w-full max-w-[440px]' : 'w-[236px] max-w-full',
      )}
      data-testid="spark-photo"
    >
      {onOpen ? (
        <button
          type="button"
          onClick={() => onOpen(media)}
          aria-label={`Open photo: ${of}`}
          title="Tap to see the full picture description"
          className="block w-full cursor-zoom-in text-left"
        >
          {visual}
        </button>
      ) : (
        visual
      )}
      <div className="bg-[#14141f] px-3 py-2">
        <p className={cx('leading-snug break-words text-zinc-400', big ? 'text-[13px]' : 'text-[11px]')}>
          <span className="mr-1" aria-hidden>
            📷
          </span>
          {of}
        </p>
        {media.caption && (
          <p className={cx('mt-1 leading-snug break-words text-zinc-100', big ? 'text-[15px]' : 'text-[12.5px]')}>{media.caption}</p>
        )}
      </div>
    </div>
  );
}

const fmtSec = (sec: number) => `0:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;

/** A pretend voice note: play button, animated waveform, duration and an optional transcript. */
export function SparkVoiceBubble({ media, mine }: { media: SparkMedia; mine?: boolean }) {
  const sec = Math.max(1, Math.round(media.sec ?? 6));
  const text = media.text || '';
  const bars = useMemo(() => voiceWave(text || 'voice', 24), [text]);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showText, setShowText] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const startProgress = progress;
    const startedAt = Date.now();
    const t = setInterval(() => {
      const p = startProgress + (Date.now() - startedAt) / (sec * 1000);
      if (p >= 1) {
        clearInterval(t);
        setPlaying(false);
        setProgress(0);
      } else {
        setProgress(p);
      }
    }, 80);
    return () => clearInterval(t);
    // progress is read once per play run on purpose
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, sec]);

  const remaining = Math.max(0, Math.ceil(sec * (1 - progress)));
  return (
    <div
      className={cx('rounded-[20px] px-2.5 py-2', mine ? 'text-white' : 'bg-white/[0.08] text-zinc-100')}
      style={mine ? { background: 'rgba(255,255,255,.14)' } : undefined}
      data-testid="spark-voice"
    >
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          aria-label={playing ? 'Pause voice note' : 'Play voice note'}
          onClick={() => setPlaying((p) => !p)}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
        >
          {playing ? (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden>
              <rect x="1.5" y="1" width="3" height="10" rx="1" />
              <rect x="7.5" y="1" width="3" height="10" rx="1" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 12 12" fill="currentColor" aria-hidden>
              <path d="M2.5 1.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L3.42.7a.6.6 0 0 0-.92.5Z" />
            </svg>
          )}
        </button>
        <div className="flex h-7 flex-1 items-center gap-[2.5px]" aria-hidden>
          {bars.map((h, i) => {
            const passed = i / bars.length < progress;
            return (
              <span
                key={i}
                className={cx('w-[2.5px] rounded-full', playing && 'spark-bar')}
                style={{
                  height: `${Math.round(h * 100)}%`,
                  background: 'currentColor',
                  opacity: playing ? (passed ? 1 : 0.4) : passed ? 1 : 0.55,
                  animationDelay: `${(i % 6) * 90}ms`,
                }}
              />
            );
          })}
        </div>
        <span className="shrink-0 text-[11px] tabular-nums opacity-75">{playing ? fmtSec(remaining) : fmtSec(sec)}</span>
        <button
          type="button"
          aria-label={showText ? 'Hide voice note transcript' : 'Show voice note transcript'}
          title={showText ? 'Hide what they said' : 'What did they say?'}
          onClick={() => setShowText((v) => !v)}
          className={cx(
            'grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[9px] font-semibold tracking-tight transition',
            showText ? 'bg-white/25 text-white' : 'bg-white/10 text-white/70 hover:bg-white/20',
          )}
        >
          Aa
        </button>
      </div>
      {showText && text && (
        <p className="mt-2 border-t border-white/10 px-1 pt-1.5 text-[12px] leading-snug italic opacity-90">{text}</p>
      )}
    </div>
  );
}

export function SparkTypingDots() {
  return (
    <div className="flex items-center gap-1 py-1" data-testid="spark-typing">
      {[0, 1, 2].map((i) => (
        <span key={i} className="spark-dot h-1.5 w-1.5 rounded-full bg-zinc-300" style={{ animationDelay: `${i * 140}ms` }} />
      ))}
    </div>
  );
}
