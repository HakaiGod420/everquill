import { useMemo } from 'react';
import { ChevronRight, MessageCircle } from 'lucide-react';
import type { Character, Chat } from '../../types';
import { SPARK_SKINS, deriveProfile, sparkChats, sparkPreviewText, unreadCount } from '../../lib/spark';
import { cx, formatRelative } from '../../lib/util';
import { useLibrary } from '../../store/library';
import { useSpark } from '../../store/spark';
import { Avatar } from '../ui';

/* ------------------------------------------------------------------ */
/* Chats — the match list                                              */
/* ------------------------------------------------------------------ */

export function SparkChats() {
  const chats = useLibrary((s) => s.chats);
  const cards = useLibrary((s) => s.cards);
  const typing = useSpark((s) => s.typing);
  const openChat = useSpark((s) => s.openChat);
  const setTab = useSpark((s) => s.setTab);

  const list = useMemo(() => {
    const rows: Array<{ chat: Chat; char: Character; preview: string; unread: number; isTyping: boolean }> = [];
    for (const chat of sparkChats(chats)) {
      const char = cards.find((c) => c.id === chat.characterId);
      if (!char) continue;
      const last = chat.messages[chat.messages.length - 1];
      const preview = last ? sparkPreviewText(last) : 'Matched — say hi 👋';
      rows.push({ chat, char, preview, unread: unreadCount(chat), isTyping: !!typing[chat.id] });
    }
    return rows;
  }, [chats, cards, typing]);

  if (list.length === 0) {
    return (
      <div className="scroll-thin flex min-h-0 flex-1 overflow-y-auto px-8 py-4" data-testid="spark-chats-empty">
        <div className="m-auto flex flex-col items-center text-center">
        <div className="grid h-16 w-16 place-items-center rounded-3xl border border-white/10 bg-white/[0.05] text-2xl">
          <MessageCircle size={26} className="text-zinc-400" />
        </div>
        <h3 className="font-display mt-4 text-xl font-semibold text-white">No matches yet</h3>
        <p className="mt-1.5 max-w-[240px] text-sm text-zinc-400">
          Swipe right on someone you like. If they match, their first message lands here.
        </p>
        <button
          type="button"
          onClick={() => setTab('discover')}
          className="gradient-accent glow-accent tap-highlight mt-5 flex h-11 items-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white"
        >
          Start swiping
        </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-2.5 py-2" data-testid="spark-chat-list">
      <ul className="space-y-1">
        {list.map(({ chat, char, preview, unread, isTyping }) => {
          const profile = deriveProfile(char);
          const skin = profile.skin ?? 'spark';
          const last = chat.messages[chat.messages.length - 1];
          const time = last ? formatRelative(last.createdAt) : '';
          return (
            <li key={chat.id}>
              <button
                type="button"
                data-testid="spark-chat-row"
                data-chat-id={chat.id}
                onClick={() => openChat(chat.id)}
                className="tap-highlight flex w-full items-center gap-3 rounded-2xl border border-transparent px-2 py-2.5 text-left hover:border-white/[0.06] hover:bg-white/[0.045]"
              >
                <div className="relative shrink-0">
                  <Avatar name={char.name} src={char.avatar} enlarge={false} className="h-13 w-13 rounded-full" textClass="text-lg" />
                  {unread > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-rose-500 px-1 text-[9.5px] font-bold text-white shadow">
                      {unread > 9 ? '9+' : unread}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className={cx('truncate text-sm font-semibold', unread > 0 ? 'text-white' : 'text-zinc-100')}>{char.name}</span>
                    <span className="shrink-0 text-[9px] tracking-wider text-zinc-500 uppercase">
                      {SPARK_SKINS[skin].name}
                    </span>
                    <span className="ml-auto shrink-0 text-[10.5px] text-zinc-500">{time}</span>
                  </div>
                  {isTyping ? (
                    <span className="mt-0.5 block text-[12.5px] font-medium text-rose-300">typing…</span>
                  ) : (
                    <span className={cx('mt-0.5 block truncate text-[12.5px]', unread > 0 ? 'text-zinc-200' : 'text-zinc-500')}>
                      {last ? (last.role === 'user' ? `You: ${preview}` : preview) : preview}
                    </span>
                  )}
                </div>
                <ChevronRight size={15} className="shrink-0 text-zinc-600" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
