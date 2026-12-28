import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useUi } from '../store/ui';
import { cx } from '../lib/util';
import { avatarGradient } from './ui';

/**
 * Full-screen picture viewer opened by clicking any avatar (character or {{user}}).
 * Closes on backdrop click, the close button, or Escape.
 */
export function Lightbox() {
  const picture = useUi((s) => s.lightbox);
  const close = useUi((s) => s.closeLightbox);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [picture?.src]);

  useEffect(() => {
    if (!picture) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picture, close]);

  if (!picture) return null;
  const { name, src } = picture;
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  const showImg = !!src && !broken;

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center p-4 sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label={`${name} — picture`}
    >
      <div className="anim-fade absolute inset-0 bg-black/80 backdrop-blur-md" onClick={close} />

      <div className="safe-top safe-bottom relative flex max-h-full w-full flex-col items-center justify-center gap-3">
        <button
          type="button"
          aria-label="Close picture"
          title="Close"
          onClick={close}
          className="tap-highlight absolute -top-1 right-0 z-10 grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-black/45 text-zinc-100 shadow-xl backdrop-blur-xl transition hover:bg-white/15 active:scale-95 sm:-top-2 sm:right-2"
        >
          <X size={20} />
        </button>

        <div className="anim-pop aurora-border relative max-w-full overflow-hidden rounded-[1.75rem] border border-white/15 bg-[#0c0c17] shadow-2xl shadow-black/70">
          {showImg ? (
            <img
              src={src}
              alt={name}
              draggable={false}
              onError={() => setBroken(true)}
              className="block max-h-[68dvh] max-w-[88vw] object-contain sm:max-h-[74dvh] sm:max-w-[70vw]"
            />
          ) : (
            <div
              className={cx('grid h-56 w-56 place-items-center sm:h-72 sm:w-72')}
              style={{ background: avatarGradient(name) }}
            >
              <span className="font-display text-7xl font-semibold text-white/90 sm:text-8xl">{initial}</span>
            </div>
          )}
        </div>

        <div className="anim-rise max-w-[88vw] truncate rounded-full border border-white/10 bg-black/50 px-4 py-1.5 text-xs font-medium tracking-wide text-zinc-100 backdrop-blur-xl">
          {name}
        </div>
        <p className="text-[10px] text-zinc-500">Tap outside or press Esc to close</p>
      </div>
    </div>
  );
}
