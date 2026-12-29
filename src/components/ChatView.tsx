import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, BookOpen, ChevronDown, Sparkles } from 'lucide-react';
import { useLibrary } from '../store/library';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { cx } from '../lib/util';
import { Avatar } from './ui';
import { MessageItem } from './MessageItem';
import { activeRecaps, recapCoveredIds } from '../lib/summarize';
import { StatsHud } from './StatsHud';

const WIDTH: Record<string, string> = {
  narrow: 'max-w-2xl',
  comfortable: 'max-w-3xl',
  wide: 'max-w-5xl',
};

export function ChatView() {
  const chat = useLibrary((s) => s.chats.find((c) => c.id === s.activeChatId));
  const char = useLibrary((s) => s.cards.find((c) => c.id === s.activeCharId));
  const generating = useLibrary((s) => s.generating);
  const theme = useSettings((s) => s.theme);
  const userName = useSettings((s) => s.userName.trim() || 'Traveler');
  const userAvatar = useSettings((s) => s.userAvatar);
  const autoScroll = useSettings((s) => s.autoScroll);
  const setDraft = useUi((s) => s.setDraft);
  const scrollTick = useUi((s) => s.scrollTick);

  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const summarizeOn = useSettings((s) => !!s.extensions.summarize?.enabled);
  /** Usable recap list of the open chat (null when none, stale, empty or orphaned). */
  const activeRecap = useMemo(() => (chat && summarizeOn ? activeRecaps(chat) : null), [chat, summarizeOn]);
  /** Messages folded into the recap list: hidden from the prompt, marked “In recap” in the thread. */
  const inRecap = useMemo(
    () => (chat && activeRecap ? recapCoveredIds(chat, true) : new Set<string>()),
    [chat, activeRecap],
  );

  const messages = chat?.messages ?? [];
  const chatId = chat?.id;
  const last = messages[messages.length - 1];
  const signature = last ? `${messages.length}:${last.content.length}:${last.reasoning?.length ?? 0}:${last.pending ? 1 : 0}` : 'empty';

  const scrollToBottom = (behavior: ScrollBehavior = 'auto') => {
    const el = scrollRef.current;
    if (!el) return;
    if (behavior === 'smooth') {
      const start = el.scrollTop;
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      // Some webviews / reduced-motion / headless browsers ignore smooth scrolls — fall back to a jump.
      window.setTimeout(() => {
        const target = el.scrollHeight - el.clientHeight;
        if (Math.abs(el.scrollTop - start) < 2 && Math.abs(el.scrollTop - target) > 6) el.scrollTop = el.scrollHeight;
      }, 240);
      return;
    }
    el.scrollTop = el.scrollHeight;
  };

  // Jump to the latest message when switching chats.
  useEffect(() => {
    pinnedRef.current = true;
    setShowJump(false);
    const id = requestAnimationFrame(() => scrollToBottom('auto'));
    return () => cancelAnimationFrame(id);
  }, [chatId]);

  // Follow the stream while pinned to the bottom (autoScroll).
  useEffect(() => {
    if (!autoScroll || !pinnedRef.current) return;
    scrollToBottom('auto');
  }, [signature, autoScroll]);

  // A message was just sent from the composer: re-pin and jump to the newest text even if the
  // reader had scrolled up to re-read something.
  useEffect(() => {
    if (!scrollTick) return;
    pinnedRef.current = true;
    setShowJump(false);
    const id = requestAnimationFrame(() => scrollToBottom('auto'));
    return () => cancelAnimationFrame(id);
  }, [scrollTick]);

  // Release the follow lock on the very first deliberate scroll gesture (wheel up, finger drag down,
  // scrollbar drag, PageUp/ArrowUp). Waiting for the scroll event was too late: a streaming flush could
  // snap the view back to the bottom before the finger had moved far enough, which felt like a locked scroll.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let touchY: number | null = null;
    const release = () => {
      if (!pinnedRef.current) return;
      pinnedRef.current = false;
      setShowJump(true);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) release();
    };
    const onTouchStart = (e: TouchEvent) => {
      touchY = e.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (touchY === null) return;
      const y = e.touches[0]?.clientY ?? touchY;
      if (y - touchY > 6) release(); // finger moving down = reading earlier text
      touchY = y;
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.target === el) release(); // grabbing the scrollbar
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Home') release();
    };
    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('keydown', onKeyDown);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('keydown', onKeyDown);
    };
  }, [chatId]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (dist < 48) {
      // Back at the bottom: resume following the stream.
      if (!pinnedRef.current) pinnedRef.current = true;
      if (showJump) setShowJump(false);
    } else if (dist > 160) {
      if (pinnedRef.current) pinnedRef.current = false;
      if (!showJump) setShowJump(true);
    }
  };

  const greetingSwipes = useMemo(() => {
    if (messages.length !== 1) return 0;
    const first = messages[0];
    return first.role === 'assistant' && (first.swipes?.length ?? 0) > 1 ? first.swipes!.length : 0;
  }, [messages]);

  if (!chat || !char) return null;

  const regenerate = (id: string) => void useLibrary.getState().regenerate(id);
  const continueLast = () => void useLibrary.getState().continueLast();

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* ambient character backdrop */}
      {char.avatar && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            src={char.avatar}
            alt=""
            aria-hidden
            className="h-full w-full scale-125 object-cover opacity-[0.14] blur-3xl saturate-150"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[var(--app-bg)]/80" />
        </div>
      )}

      {/* pinned stats strip (RPG stats / Chat tracker) — stays visible while the thread scrolls */}
      <div className="relative z-10 shrink-0 px-3.5 pt-2 sm:px-6 sm:pt-3">
        <div className={cx('mx-auto w-full', WIDTH[theme.chatWidth])}>
          <StatsHud />
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="scroll-thin relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div className={cx('mx-auto w-full px-3.5 pt-6 pb-8 sm:px-6 sm:pt-8', WIDTH[theme.chatWidth])}>
          {messages.length === 0 ? (
            <div className="anim-rise mx-auto mt-6 flex max-w-md flex-col items-center text-center sm:mt-16">
              <Avatar name={char.name} src={char.avatar} className="h-28 w-28 rounded-[2rem] shadow-2xl shadow-black/50" textClass="text-5xl" />
              <h2 className="font-display mt-5 text-2xl font-semibold tracking-tight text-white">{char.name}</h2>
              {char.tags.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                  {char.tags.slice(0, 5).map((t) => (
                    <span key={t} className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-400">
                      {t}
                    </span>
                  ))}
                </div>
              )}
              <p className="mt-4 text-sm leading-relaxed text-zinc-400">
                The page is blank and {char.name} is waiting. Write the first line and the story begins.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                {['I step inside and look around.', 'Set the scene for me.'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setDraft(s)}
                    className="tap-highlight rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.09] hover:text-white"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className={cx('chat-thread flex flex-col gap-5 sm:gap-6', theme.reading === 'messaging' && 'chat-messaging')}>
              {messages.map((m, i) => {
                const nowKept = i > 0 && inRecap.has(messages[i - 1].id) && !inRecap.has(m.id);
                return (
                  <Fragment key={m.id}>
                    {nowKept && activeRecap && (
                      /* The recap list sits in the thread like one more message: a separate muted bubble with a
                         book icon, collapsed to one line by default. */
                      <div className="anim-fade flex gap-2.5 sm:gap-4" data-testid="recap-bubble">
                        {theme.showAvatars && (
                          <span
                            className="mt-5 grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 sm:h-9 sm:w-9"
                            title="Story recap — hidden from the chat, sent to the model"
                            aria-hidden
                          >
                            <BookOpen size={15} className="text-accent" />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 flex items-center gap-2 px-1 text-[11px]">
                            <span className="shrink-0 font-medium text-zinc-300">Story recap</span>
                            <span className="min-w-0 flex-1 truncate text-zinc-500">
                              {activeRecap.recaps.length} recap{activeRecap.recaps.length === 1 ? '' : 's'} ·{' '}
                              {activeRecap.covered} message{activeRecap.covered === 1 ? '' : 's'} hidden
                            </span>
                            <button
                              type="button"
                              aria-expanded={recapOpen}
                              aria-label={recapOpen ? 'Hide recap text' : 'Show recap text'}
                              onClick={() => setRecapOpen((v) => !v)}
                              className="tap-highlight inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
                            >
                              {recapOpen ? 'Hide' : 'Show'}
                              <ChevronDown size={12} className={cx('transition', recapOpen && 'rotate-180')} />
                            </button>
                          </div>
                          <div className="rounded-2xl rounded-tl-md border border-dashed border-white/[0.12] bg-white/[0.02] px-4 py-3 sm:px-5 sm:py-3.5">
                            {recapOpen ? (
                              <ol className="space-y-2.5">
                                {activeRecap.recaps.map((r, i) => (
                                  <li key={r.id} className="flex gap-2.5">
                                    <span className="mt-0.5 h-fit shrink-0 rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-px font-mono text-[10px] text-zinc-500">
                                      {i + 1} · {r.covered} msg
                                    </span>
                                    <span className="prose-rp min-w-0 flex-1 text-[13px] leading-relaxed text-zinc-400 opacity-90">
                                      {r.text}
                                    </span>
                                  </li>
                                ))}
                              </ol>
                            ) : (
                              <p className="truncate text-xs text-zinc-500 italic">
                                {activeRecap.recaps[activeRecap.recaps.length - 1].text}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                    <MessageItem
                      msg={m}
                      char={char}
                      userName={userName}
                      userAvatar={userAvatar || undefined}
                      theme={theme}
                      isLast={i === messages.length - 1}
                      isGreeting={i === 0 && m.role === 'assistant'}
                      pendingAny={generating}
                      onRegenerate={() => regenerate(m.id)}
                      onContinue={continueLast}
                      inRecap={inRecap.has(m.id)}
                    />
                  </Fragment>
                );
              })}

              {greetingSwipes > 1 && (
                <div className="anim-fade flex flex-wrap items-center gap-2 pl-[42px] sm:pl-[52px]">
                  <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                    <Sparkles size={12} className="text-accent" /> Alternate openings:
                  </span>
                  {Array.from({ length: greetingSwipes }, (_, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => useLibrary.getState().setSwipe(messages[0].id, i)}
                      className={cx(
                        'tap-highlight rounded-full border px-2.5 py-1 text-[11px] font-medium',
                        (messages[0].swipeIndex ?? 0) === i
                          ? 'border-accent-soft bg-accent-soft text-white'
                          : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:text-white',
                      )}
                    >
                      Opening {i + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {showJump && (
        <button
          type="button"
          onClick={() => {
            pinnedRef.current = true;
            setShowJump(false);
            scrollToBottom('smooth');
          }}
          aria-label="Scroll to bottom"
          className="glass-strong anim-pop absolute bottom-3 left-1/2 z-10 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full text-zinc-200 shadow-xl hover:text-white"
        >
          <ArrowDown size={16} />
        </button>
      )}
    </div>
  );
}
