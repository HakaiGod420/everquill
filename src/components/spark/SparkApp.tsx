import { useEffect, useMemo } from 'react';
import { Flame, Heart, MessageCircle, UserRound, X } from 'lucide-react';
import type { SparkSkin } from '../../types';
import { SPARK_SKINS, deriveProfile, sparkChats, sparkDeck, unreadCount } from '../../lib/spark';
import { useLibrary } from '../../store/library';
import { useSettings } from '../../store/settings';
import { useSpark } from '../../store/spark';
import { SkinGlyph, SparkPhoto, SKIN_GRADIENT } from './SparkVisuals';
import { SparkChat } from './SparkChat';
import { SparkChats } from './SparkChats';
import { SparkDiscover } from './SparkDiscover';
import { SparkProfileSheet } from './SparkProfileSheet';
import { SparkProfileTab } from './SparkProfileTab';

/* ------------------------------------------------------------------ */
/* Spark — full-screen dating-app game mode                            */
/* ------------------------------------------------------------------ */

export function SparkApp() {
  const open = useSpark((s) => s.open);
  const tab = useSpark((s) => s.tab);
  const activeChatId = useSpark((s) => s.activeChatId);
  const match = useSpark((s) => s.match);
  const profileOf = useSpark((s) => s.profileOf);
  const closeAll = useSpark((s) => s.closeAll);
  const closeProfile = useSpark((s) => s.closeProfile);

  // Characters may double-text while the app stays open (and catch up when you come back).
  useEffect(() => {
    if (!open) return;
    const first = setTimeout(() => useSpark.getState().proactiveTick(), 2500);
    const iv = setInterval(() => useSpark.getState().proactiveTick(), 15000);
    return () => {
      clearTimeout(first);
      clearInterval(iv);
    };
  }, [open]);

  // Esc closes the top-most Spark layer (profile sheet first), exactly like a modal — then returns to Everquill.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (useSpark.getState().profileOf) {
        useSpark.getState().closeProfile();
        return;
      }
      useSpark.getState().closeAll();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closeProfile]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[75] flex items-stretch justify-center bg-[#05050a] sm:items-center sm:p-4" data-testid="spark-app">
      <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#0a0a14] sm:h-[min(900px,calc(100dvh-32px))] sm:max-w-[430px] sm:rounded-[34px] sm:border sm:border-white/10 sm:shadow-[0_30px_90px_rgba(0,0,0,.7)] md:max-w-[940px] md:rounded-[36px]">
        {activeChatId ? (
          <div className="flex min-h-0 flex-1">
            {/* tablets: matches column beside the conversation */}
            <aside className="hidden w-[312px] shrink-0 flex-col border-r border-white/[0.07] bg-[#0a0a14] md:flex">
              <SparkTopBar />
              <SparkChats />
              <SparkTabBar />
            </aside>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <SparkChat chatId={activeChatId} />
            </div>
          </div>
        ) : (
          <>
            <SparkTopBar />
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {tab === 'discover' && <SparkDiscover />}
              {tab === 'chats' && <SparkChats />}
              {tab === 'profile' && <SparkProfileTab />}
            </div>
            <SparkTabBar />
          </>
        )}
        {match && !activeChatId && <SparkMatchOverlay />}
        {profileOf && <SparkProfileSheet />}

        {/* exit back to the roleplay library */}
        <button
          type="button"
          aria-label="Leave Spark and go back to Everquill"
          title="Back to Everquill"
          onClick={() => closeAll()}
          className="absolute top-2 right-2 z-50 grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-black/45 text-zinc-300 backdrop-blur transition hover:bg-black/70 hover:text-white"
        >
          <X size={17} />
        </button>
      </div>
    </div>
  );
}

function SparkTopBar() {
  const tab = useSpark((s) => s.tab);
  const activeChatId = useSpark((s) => s.activeChatId);
  const cards = useLibrary((s) => s.cards);
  const chats = useLibrary((s) => s.chats);
  const swiped = useSettings((s) => s.spark?.swiped ?? {});

  const skin: SparkSkin = useMemo(() => {
    if (activeChatId) {
      const chat = chats.find((c) => c.id === activeChatId);
      const char = chat ? cards.find((c) => c.id === chat.characterId) : undefined;
      if (char) return deriveProfile(char).skin ?? 'spark';
    }
    const deck = sparkDeck(cards, swiped);
    if (deck[0]) return deriveProfile(deck[0]).skin ?? 'spark';
    return 'spark';
  }, [cards, swiped, activeChatId, chats]);
  const info = SPARK_SKINS[skin];
  const deckCount = useMemo(() => sparkDeck(cards, swiped).length, [cards, swiped]);
  const matchCount = useMemo(() => sparkChats(chats).length, [chats]);

  const subtitle = activeChatId
    ? `chatting · ${info.name}`
    : tab === 'discover'
      ? deckCount > 0
        ? `${deckCount} ${deckCount === 1 ? 'profile' : 'profiles'} nearby`
        : 'no new profiles — for now'
      : tab === 'chats'
        ? matchCount > 0
          ? `${matchCount} ${matchCount === 1 ? 'match' : 'matches'}`
          : info.tagline
        : 'your profile';

  return (
    <header className="flex items-center gap-3 border-b border-white/[0.06] px-4 pt-4 pb-3 pr-14">
      <div
        className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-white shadow-lg"
        style={{ background: SKIN_GRADIENT[skin] }}
      >
        <SkinGlyph skin={skin} size={18} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-display text-[19px] leading-none font-semibold tracking-tight text-white">{info.name}</div>
        <div className="mt-1 truncate text-[10px] font-medium tracking-[0.14em] text-zinc-500 uppercase">{subtitle}</div>
      </div>
    </header>
  );
}

function SparkTabBar() {
  const tab = useSpark((s) => s.tab);
  const setTab = useSpark((s) => s.setTab);
  const chats = useLibrary((s) => s.chats);
  const unread = useMemo(() => sparkChats(chats).reduce((n, c) => n + unreadCount(c), 0), [chats]);

  const items: Array<{ id: 'discover' | 'chats' | 'profile'; label: string; icon: React.ReactNode }> = [
    { id: 'discover', label: 'Discover', icon: <Flame size={20} /> },
    { id: 'chats', label: 'Chats', icon: <MessageCircle size={20} /> },
    { id: 'profile', label: 'Profile', icon: <UserRound size={20} /> },
  ];

  return (
    <nav className="safe-bottom flex items-stretch border-t border-white/[0.07] bg-[#0c0c17]/95 px-3 py-1.5 backdrop-blur" aria-label="Spark tabs">
      {items.map((it) => {
        const active = tab === it.id;
        return (
          <button
            key={it.id}
            type="button"
            aria-label={`Spark ${it.label}`}
            aria-current={active ? 'page' : undefined}
            onClick={() => setTab(it.id)}
            className={`tap-highlight relative flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-medium ${
              active ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span className="relative">
              {it.icon}
              {it.id === 'chats' && unread > 0 && (
                <span className="absolute -top-1.5 -right-2.5 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white shadow">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </span>
            {it.label}
            {active && <span className="absolute -bottom-0.5 h-1 w-1 rounded-full bg-white" />}
          </button>
        );
      })}
    </nav>
  );
}

function SparkMatchOverlay() {
  const match = useSpark((s) => s.match);
  const openChat = useSpark((s) => s.openChat);
  const dismissMatch = useSpark((s) => s.dismissMatch);
  const cards = useLibrary((s) => s.cards);
  const userName = useSettings((s) => s.userName);
  const userAvatar = useSettings((s) => s.userAvatar);

  const char = match ? cards.find((c) => c.id === match.charId) : undefined;
  if (!match || !char) return null;
  const profile = deriveProfile(char);
  const skin = profile.skin ?? 'spark';
  const info = SPARK_SKINS[skin];
  const you = (userName || '').trim() || 'You';

  return (
    <div
      className="absolute inset-0 z-40 flex flex-col items-center justify-center overflow-hidden px-6 text-center"
      data-testid="spark-match"
      style={{ background: `linear-gradient(165deg, #1a0a14 0%, #12091a 45%, #07070d 100%)` }}
    >
      <div className="absolute -top-24 -left-16 h-64 w-64 rounded-full opacity-40 blur-3xl" style={{ background: SKIN_GRADIENT[skin] }} />
      <div className="absolute -right-20 -bottom-16 h-72 w-72 rounded-full opacity-25 blur-3xl" style={{ background: SKIN_GRADIENT[skin] }} />
      <div className="anim-pop relative flex items-center justify-center gap-[-12px]">
        <SparkPhoto
          name={char.name}
          src={char.avatar}
          skin={skin}
          className="h-32 w-28 -rotate-6 rounded-[26px] border-2 border-white/25 shadow-2xl"
          textClass="text-4xl"
        />
        <div
          className="-ml-4 grid h-14 w-14 place-items-center rounded-full border-2 border-[#1a0a14] text-white shadow-xl"
          style={{ background: SKIN_GRADIENT[skin] }}
        >
          <Heart size={24} fill="currentColor" />
        </div>
        <SparkPhoto
          name={you}
          src={userAvatar || undefined}
          skin={skin}
          className="-ml-4 h-32 w-28 rotate-6 rounded-[26px] border-2 border-white/25 shadow-2xl"
          textClass="text-4xl"
        />
      </div>
      <div className="anim-rise relative mt-6">
        <div className="text-[10px] font-semibold tracking-[0.3em] text-white/50 uppercase">{info.name}</div>
        <h2 className="font-display mt-1 text-4xl font-semibold tracking-tight text-white">{info.matchTitle}</h2>
        <p className="mt-2 text-sm text-zinc-300">
          {info.matchSub} — {char.name} and {you} matched.
        </p>
      </div>
      <div className="anim-rise relative mt-8 flex w-full max-w-[280px] flex-col gap-2">
        <button
          type="button"
          onClick={() => openChat(match.chatId)}
          className="gradient-accent glow-accent tap-highlight flex h-12 items-center justify-center gap-2 rounded-2xl text-sm font-semibold text-white"
          style={{ background: SKIN_GRADIENT[skin] }}
        >
          <MessageCircle size={17} /> Send a message
        </button>
        <button
          type="button"
          onClick={dismissMatch}
          className="tap-highlight h-11 rounded-2xl border border-white/10 bg-white/[0.05] text-sm font-medium text-zinc-200 hover:bg-white/[0.09]"
        >
          Keep swiping
        </button>
      </div>
    </div>
  );
}
