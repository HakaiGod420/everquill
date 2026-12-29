import { useEffect, useMemo, useRef, useState } from 'react';
import { Briefcase, Heart, Info, MapPin, RotateCcw, Star, X } from 'lucide-react';
import { SPARK_SKINS, deriveProfile, distanceLabel, sparkDeck } from '../../lib/spark';
import { cx } from '../../lib/util';
import { useLibrary } from '../../store/library';
import { useSettings } from '../../store/settings';
import { useSpark } from '../../store/spark';
import { useUi } from '../../store/ui';
import { SkinGlyph, SparkPhoto, SKIN_GRADIENT } from './SparkVisuals';

/* ------------------------------------------------------------------ */
/* Discover — the swipe deck                                           */
/* ------------------------------------------------------------------ */

export function SparkDiscover() {
  const cards = useLibrary((s) => s.cards);
  const swiped = useSettings((s) => s.spark?.swiped ?? {});
  const swipe = useSpark((s) => s.swipe);
  const resetDeck = useSpark((s) => s.resetDeck);
  const openProfile = useSpark((s) => s.openProfile);
  const setOpen = useSpark((s) => s.setOpen);
  const stopAll = useSpark((s) => s.stopAll);
  const toast = useUi((s) => s.toast);

  const deck = useMemo(() => sparkDeck(cards, swiped), [cards, swiped]);
  const top = deck[0];
  const next = deck[1];

  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [fly, setFly] = useState<{ id: string; dir: 'left' | 'right' } | null>(null);
  const startRef = useRef<{ x: number; y: number; id: string } | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const commitSwipe = (id: string, dir: 'left' | 'right') => {
    if (fly) return;
    startRef.current = null;
    setDrag(null);
    setFly({ id, dir });
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setFly(null);
      swipe(id, dir === 'right' ? 'like' : 'pass');
    }, 230);
  };

  if (!top) {
    const noCards = cards.length === 0;
    return (
      <div className="scroll-thin flex min-h-0 flex-1 overflow-y-auto px-8 py-4" data-testid="spark-deck-empty">
        <div className="m-auto flex flex-col items-center text-center">
        <div className="grid h-16 w-16 place-items-center rounded-3xl text-2xl shadow-2xl" style={{ background: SKIN_GRADIENT.spark }}>
          <span aria-hidden>{noCards ? '🃏' : '💘'}</span>
        </div>
        <h3 className="font-display mt-4 text-xl font-semibold text-white">{noCards ? 'No cards yet' : 'You’ve seen everyone'}</h3>
        <p className="mt-1.5 max-w-[270px] text-[13px] leading-relaxed text-zinc-400">
          {noCards
            ? 'Import or create character cards in Everquill and they show up here as dating profiles.'
            : 'New cards join the deck automatically. Or give it another spin — maybe someone deserves a second look.'}
        </p>
        <div className="mt-4 flex w-full max-w-[250px] flex-col gap-2">
          {!noCards && (
            <button
              type="button"
              onClick={() => resetDeck()}
              className="tap-highlight flex h-10 items-center justify-center gap-2 rounded-2xl border border-white/12 bg-white/[0.06] text-[13px] font-medium text-zinc-100 hover:bg-white/[0.1]"
            >
              <RotateCcw size={15} /> Shuffle the deck again
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              stopAll();
              setOpen(false);
            }}
            className="tap-highlight h-10 rounded-2xl border border-white/10 bg-white/[0.03] text-[13px] font-medium text-zinc-300 hover:bg-white/[0.07]"
          >
            Back to library
          </button>
        </div>
        </div>
      </div>
    );
  }

  const profile = deriveProfile(top);
  const skin = profile.skin ?? 'spark';
  const info = SPARK_SKINS[skin];
  const dist = distanceLabel(top.id, profile);
  const dragging = drag?.id === top.id;
  const dx = dragging ? drag.dx : fly?.id === top.id ? (fly.dir === 'right' ? 640 : -640) : 0;
  const dy = dragging ? drag.dy : 0;
  const rot = dx / 18;
  const likeOpacity = Math.min(1, Math.max(0, dx / 90));
  const nopeOpacity = Math.min(1, Math.max(0, -dx / 90));

  return (
    <div className="flex min-h-0 flex-1 flex-col px-3.5 pt-3 pb-2 md:px-6 md:pt-4 md:pb-4">
      <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(0,430px)_minmax(260px,1fr)] md:gap-7">
        <div className="flex min-h-0 flex-1 flex-col">
      {/* card stack */}
      <div className="relative min-h-0 flex-1" data-testid="spark-deck">
        {next && (
          <div className="pointer-events-none absolute inset-x-2 top-2 bottom-0 scale-[0.955] overflow-hidden rounded-[28px] border border-white/[0.06] opacity-55">
            <SparkPhoto
              name={next.name}
              src={next.avatar}
              skin={deriveProfile(next).skin ?? 'spark'}
              className="h-full w-full"
              textClass="text-6xl"
            />
          </div>
        )}
        <div
          key={top.id}
          data-testid="spark-card"
          data-char-id={top.id}
          onPointerDown={(e) => {
            if (fly) return;
            if ((e.target as HTMLElement).closest('button')) return;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            startRef.current = { x: e.clientX, y: e.clientY, id: top.id };
            setDrag({ id: top.id, dx: 0, dy: 0 });
          }}
          onPointerMove={(e) => {
            const st = startRef.current;
            if (!st || st.id !== top.id) return;
            setDrag({ id: st.id, dx: e.clientX - st.x, dy: e.clientY - st.y });
          }}
          onPointerUp={(e) => {
            const st = startRef.current;
            startRef.current = null;
            if (!st || st.id !== top.id) return;
            const move = e.clientX - st.x;
            if (Math.abs(move) > 90) commitSwipe(st.id, move > 0 ? 'right' : 'left');
            else setDrag(null);
          }}
          onPointerCancel={() => {
            startRef.current = null;
            setDrag(null);
          }}
          className="absolute inset-0 cursor-grab touch-none overflow-hidden rounded-[28px] border border-white/10 bg-[#11111d] shadow-[0_18px_50px_rgba(0,0,0,.55)] select-none active:cursor-grabbing"
          style={{
            transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`,
            transition: dragging ? 'none' : 'transform .23s ease, opacity .23s ease',
            opacity: fly?.id === top.id ? 0 : 1,
          }}
        >
          {/* picture (or gradient fallback) */}
          <SparkPhoto name={top.name} src={top.avatar} skin={skin} className="absolute inset-0 h-full w-full" textClass="text-7xl" />
          {/* legibility overlays */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/92 via-black/25 to-black/15" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/55 to-transparent" />

          {/* top row: app skin + info */}
          <div className="absolute inset-x-3 top-3 flex items-center justify-between">
            <span className="flex items-center gap-1.5 rounded-full border border-white/15 bg-black/40 px-2.5 py-1 text-[10px] font-medium text-white/90 backdrop-blur">
              <SkinGlyph skin={skin} size={11} />
              via {info.name}
            </span>
            <button
              type="button"
              aria-label={`Open ${top.name}'s profile`}
              title="Full profile"
              onClick={(e) => {
                e.stopPropagation();
                openProfile(top.id);
              }}
              className="grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-black/40 text-white/90 backdrop-blur transition hover:bg-black/60"
            >
              <Info size={16} />
            </button>
          </div>

          {/* swipe stamps */}
          {likeOpacity > 0.02 && (
            <div
              className="pointer-events-none absolute top-16 left-5 -rotate-12 rounded-lg border-[3px] border-emerald-400 px-2.5 py-0.5 text-xl font-extrabold tracking-widest text-emerald-300"
              style={{ opacity: likeOpacity }}
            >
              LIKE
            </div>
          )}
          {nopeOpacity > 0.02 && (
            <div
              className="pointer-events-none absolute top-16 right-5 rotate-12 rounded-lg border-[3px] border-rose-400 px-2.5 py-0.5 text-xl font-extrabold tracking-widest text-rose-300"
              style={{ opacity: nopeOpacity }}
            >
              NOPE
            </div>
          )}

          {/* bottom info */}
          <div className="absolute inset-x-0 bottom-0 p-4">
            <div className="flex items-end gap-2">
              <h2 className="font-display min-w-0 truncate text-[28px] leading-none font-semibold tracking-tight text-white">
                {top.name}
                {profile.age ? <span className="font-normal text-white/80">, {profile.age}</span> : null}
              </h2>
              <span className="mb-0.5 flex shrink-0 items-center gap-1 rounded-full bg-white/12 px-2 py-0.5 text-[10px] text-white/85 backdrop-blur">
                <MapPin size={10} /> {dist}
              </span>
            </div>
            {profile.tagline && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-white/80">
                <Briefcase size={12} className="shrink-0 opacity-70" />
                <span className="truncate">{profile.tagline}</span>
              </div>
            )}
            <p className="mt-2 line-clamp-3 text-[12.5px] leading-relaxed text-white/80">{profile.bio}</p>
            {profile.interests.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {profile.interests.slice(0, 4).map((it) => (
                  <span key={it} className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[10.5px] text-white/90 backdrop-blur">
                    {it}
                  </span>
                ))}
                {profile.interests.length > 4 && (
                  <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10.5px] text-white/60">
                    +{profile.interests.length - 4}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* actions */}
      <div className="flex shrink-0 items-center justify-center gap-5 pt-3 pb-1">
        <button
          type="button"
          aria-label="Pass"
          title="Pass"
          onClick={() => commitSwipe(top.id, 'left')}
          className="tap-highlight grid h-14 w-14 place-items-center rounded-full border border-rose-400/35 bg-[#1a1420] text-rose-300 shadow-lg hover:scale-[1.04] active:scale-95"
        >
          <X size={25} strokeWidth={2.4} />
        </button>
        <button
          type="button"
          aria-label="Super like"
          title="Super like ⭐"
          onClick={() => {
            if (fly) return;
            toast(`${top.name} will remember that ⭐`, 'info');
            commitSwipe(top.id, 'right');
          }}
          className="tap-highlight grid h-11 w-11 place-items-center rounded-full border border-sky-400/35 bg-[#111a24] text-sky-300 shadow-lg hover:scale-[1.04] active:scale-95"
        >
          <Star size={19} fill="currentColor" />
        </button>
        <button
          type="button"
          aria-label="Like"
          title="Like"
          onClick={() => commitSwipe(top.id, 'right')}
          className="tap-highlight grid h-14 w-14 place-items-center rounded-full text-white shadow-xl hover:scale-[1.04] active:scale-95"
          style={{ background: SKIN_GRADIENT[skin] }}
        >
          <Heart size={24} fill="currentColor" />
        </button>
      </div>
      <p className={cx('pb-0.5 text-center text-[10.5px] text-zinc-500')}>Swipe or tap — like to match, pass to move on</p>
        </div>

        {/* tablets: the full profile beside the card */}
        <aside className="hidden min-h-0 flex-col justify-center md:flex" data-testid="spark-card-details">
          <div className="scroll-thin max-h-full overflow-y-auto rounded-[28px] border border-white/[0.07] bg-white/[0.03] p-5">
            <div className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">
              <SkinGlyph skin={skin} size={12} />
              {info.name} · {info.tagline}
            </div>
            <h3 className="font-display mt-3 text-[26px] leading-tight font-semibold tracking-tight text-white">
              {top.name}
              {profile.age ? <span className="font-normal text-white/70">, {profile.age}</span> : null}
            </h3>
            {profile.tagline && <p className="mt-1 text-[13px] text-zinc-300">{profile.tagline}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] text-zinc-400">
              <span className="flex items-center gap-1 rounded-full bg-white/[0.05] px-2 py-1">
                <MapPin size={11} /> {dist}
              </span>
              <span className="rounded-full bg-white/[0.05] px-2 py-1">via {info.name}</span>
            </div>
            <div className="mt-4 text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">About</div>
            <p className="mt-1.5 text-[13px] leading-relaxed whitespace-pre-wrap text-zinc-200">{profile.bio}</p>
            {profile.interests.length > 0 && (
              <>
                <div className="mt-4 text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">Interests</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {profile.interests.map((it) => (
                    <span key={it} className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11.5px] text-zinc-200">
                      {it}
                    </span>
                  ))}
                </div>
              </>
            )}
            {profile.lookingFor && (
              <>
                <div className="mt-4 text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">Looking for</div>
                <p className="mt-1.5 text-[13px] text-zinc-200">{profile.lookingFor}</p>
              </>
            )}
            <p className="mt-4 rounded-2xl border border-white/[0.06] bg-black/20 px-3 py-2.5 text-[11px] leading-relaxed text-zinc-500">
              Like ♥ to match or pass ✕ to move on — same card on the left. The ⓘ button on the card opens the full
              profile so you can read or edit it.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
