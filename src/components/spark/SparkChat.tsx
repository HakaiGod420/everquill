import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCheck, ChevronLeft, HeartPulse, Image as ImageIcon, Info, Mic, Send, ShieldOff, Smile, X } from 'lucide-react';
import type { ChatMessage, SparkMedia, SparkSkin } from '../../types';
import {
  SPARK_SKINS,
  deriveProfile,
  sparkClock,
  sparkDayLabel,
  sparkReadState,
} from '../../lib/spark';
import { cx, formatRelative } from '../../lib/util';
import { useLibrary } from '../../store/library';
import { useSettings } from '../../store/settings';
import { useSpark } from '../../store/spark';
import { Avatar, IconButton, NumInput } from '../ui';
import { SKIN_GRADIENT, SparkPhotoBubble, SparkTypingDots, SparkVoiceBubble } from './SparkVisuals';
import { SparkStatusSheet } from './SparkStatusSheet';

const EMOJIS = ['😂', '🥺', '😏', '🔥', '❤️', '😅', '👀', '🙈', '💀', '👍', '✨', '😭'];

/* ------------------------------------------------------------------ */
/* One Spark conversation — pure texting, messenger style               */
/* ------------------------------------------------------------------ */

export function SparkChat({ chatId }: { chatId: string }) {
  const chat = useLibrary((s) => s.chats.find((c) => c.id === chatId));
  const char = useLibrary((s) => s.cards.find((c) => c.id === chat?.characterId));
  const typing = useSpark((s) => !!s.typing[chatId]);
  const showStatus = useSettings((s) => s.spark?.showStatus === true);
  const closeChat = useSpark((s) => s.closeChat);
  const markSeen = useSpark((s) => s.markSeen);
  const openProfile = useSpark((s) => s.openProfile);
  const unmatch = useSpark((s) => s.unmatch);

  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sheet, setSheet] = useState<'photo' | 'voice' | null>(null);
  const [mediaText, setMediaText] = useState('');
  const [caption, setCaption] = useState('');
  const [sec, setSec] = useState(6);
  const [confirmUnmatch, setConfirmUnmatch] = useState(false);
  const [photoView, setPhotoView] = useState<SparkMedia | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const msgCount = chat?.messages.length ?? 0;

  useEffect(() => {
    if (!chat) closeChat();
  }, [chat, closeChat]);

  // mark the chat read whenever messages arrive while it is open
  useEffect(() => {
    if (!chat) return;
    const last = chat.messages[chat.messages.length - 1];
    if (last?.role === 'assistant') markSeen(chatId);
  }, [chat, chatId, msgCount, markSeen]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chatId, msgCount, typing]);

  const profile = useMemo(() => (char ? deriveProfile(char) : null), [char]);

  if (!chat || !char || !profile) return null;
  const skin: SparkSkin = profile.skin ?? 'spark';
  const info = SPARK_SKINS[skin];
  const msgs = chat.messages;
  const lastMsg = msgs[msgs.length - 1];
  const readState = sparkReadState(chat);
  const lastUserIdx = (() => {
    for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user') return i;
    return -1;
  })();

  const status = typing ? 'typing…' : lastMsg ? `Active ${formatRelative(lastMsg.createdAt)}` : 'Active now';

  const submitText = () => {
    const t = text.trim();
    if (!t) return;
    setText('');
    setEmojiOpen(false);
    void useSpark.getState().send(chatId, [{ kind: 'text', text: t }]);
  };

  const submitMedia = () => {
    const body = mediaText.trim();
    if (!body) return;
    if (sheet === 'photo') {
      void useSpark.getState().send(chatId, [{ kind: 'photo', of: body, caption: caption.trim() || undefined }]);
    } else if (sheet === 'voice') {
      const s = Math.max(3, Math.min(60, Math.round(sec || 6)));
      void useSpark.getState().send(chatId, [{ kind: 'voice', text: body, sec: s }]);
    }
    setMediaText('');
    setCaption('');
    setSheet(null);
  };

  const rows: React.ReactNode[] = [];
  let lastDay = '';
  msgs.forEach((m: ChatMessage, i: number) => {
    const day = sparkDayLabel(m.createdAt);
    if (day !== lastDay) {
      lastDay = day;
      rows.push(
        <div key={`day-${m.id}`} className="flex justify-center py-2">
          <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-[10px] text-zinc-500">{day}</span>
        </div>,
      );
    }
    const prev = msgs[i - 1];
    const nextM = msgs[i + 1];
    const mine = m.role === 'user';
    const sameAsPrev = !!prev && prev.role === m.role && m.createdAt - prev.createdAt <= 120000 && sparkDayLabel(prev.createdAt) === day;
    const sameAsNext = !!nextM && nextM.role === m.role && nextM.createdAt - m.createdAt <= 120000 && sparkDayLabel(nextM.createdAt) === day;
    const groupStart = !sameAsPrev;
    const groupEnd = !sameAsNext;

    const bubbleBody =
      m.sparkMedia?.type === 'photo' ? (
        <SparkPhotoBubble media={m.sparkMedia} mine={mine} onOpen={(media) => setPhotoView(media)} />
      ) : m.sparkMedia?.type === 'voice' ? (
        mine ? (
          <div className="overflow-hidden rounded-[20px]" style={{ background: SKIN_GRADIENT[skin] }}>
            <SparkVoiceBubble media={m.sparkMedia} mine />
          </div>
        ) : (
          <SparkVoiceBubble media={m.sparkMedia} />
        )
      ) : (
        <div
          className={cx(
            'rounded-[20px] px-3.5 py-2 text-[13.5px] leading-[1.38] break-words whitespace-pre-wrap shadow-sm',
            mine ? 'rounded-br-[6px] text-white' : 'rounded-bl-[6px] border border-white/[0.05] bg-white/[0.075] text-zinc-100',
          )}
          style={mine ? { background: SKIN_GRADIENT[skin] } : undefined}
        >
          {m.content}
        </div>
      );

    rows.push(
      <div key={m.id} className={cx('flex items-end gap-1.5', mine ? 'justify-end' : 'justify-start', groupStart ? 'mt-2.5' : 'mt-[3px]')}>
        {!mine ? (
          groupEnd ? (
            <Avatar name={char.name} src={char.avatar} enlarge={false} className="h-7 w-7 shrink-0 rounded-full" textClass="text-[11px]" />
          ) : (
            <span className="h-7 w-7 shrink-0" aria-hidden />
          )
        ) : null}
        <div className={cx('flex min-w-0 max-w-[80%] flex-col', mine ? 'items-end' : 'items-start')}>
          {bubbleBody}
          {groupEnd && (
            <span className="mt-0.5 flex items-center gap-1 px-1 text-[9.5px] text-zinc-500">
              {mine && i === lastUserIdx && readState ? (
                <>
                  {readState === 'seen' ? <CheckCheck size={11} className="text-sky-300" /> : <Check size={11} />}
                  {readState === 'seen' ? 'Seen' : 'Delivered'}
                </>
              ) : (
                sparkClock(m.createdAt)
              )}
            </span>
          )}
        </div>
      </div>,
    );
  });

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-testid="spark-chat">
      {/* header */}
      <header className="flex shrink-0 items-center gap-1.5 border-b border-white/[0.06] bg-[#0c0c17]/95 px-1.5 py-2 pr-12 backdrop-blur">
        <span className="md:hidden">
          <IconButton label="Back to matches" onClick={closeChat}>
            <ChevronLeft size={20} />
          </IconButton>
        </span>
        <button
          type="button"
          onClick={() => openProfile(char.id)}
          className="tap-highlight flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1 py-1 text-left hover:bg-white/[0.05]"
          title="View profile"
        >
          <Avatar name={char.name} src={char.avatar} enlarge={false} className="h-9 w-9 rounded-full" textClass="text-sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-white">{char.name}</span>
            <span className={cx('block truncate text-[10.5px]', typing ? 'text-rose-300' : 'text-zinc-500')}>
              {typing ? status : `${status} · via ${info.name}`}
            </span>
          </span>
        </button>
        {showStatus && (
          <IconButton label="Match status" title="Hidden status — what they really think" onClick={() => setStatusOpen(true)} active={statusOpen}>
            <HeartPulse size={17} />
          </IconButton>
        )}
        <IconButton label="View profile" onClick={() => openProfile(char.id)}>
          <Info size={17} />
        </IconButton>
        <IconButton label="Unmatch" onClick={() => setConfirmUnmatch((v) => !v)} active={confirmUnmatch}>
          <ShieldOff size={17} />
        </IconButton>
      </header>

      {confirmUnmatch && (
        <div className="flex shrink-0 items-center gap-2 border-b border-rose-500/20 bg-rose-500/[0.08] px-3 py-2 text-[11.5px] text-rose-100">
          <span className="min-w-0 flex-1">Unmatch {char.name}? The chat goes away and their profile returns to the deck.</span>
          <button
            type="button"
            onClick={() => unmatch(chatId)}
            className="shrink-0 rounded-lg bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white"
          >
            Unmatch
          </button>
          <button type="button" onClick={() => setConfirmUnmatch(false)} className="shrink-0 rounded-lg px-2 py-1 text-[11px] text-rose-200/80">
            Cancel
          </button>
        </div>
      )}

      {/* messages */}
      <div ref={scrollRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-2">
        {msgs.length === 0 && !typing && (
          <div className="flex h-full flex-col items-center justify-center px-8 text-center">
            <Avatar name={char.name} src={char.avatar} enlarge={false} className="h-16 w-16 rounded-full" textClass="text-2xl" />
            <p className="mt-3 text-sm text-zinc-300">
              You matched with <span className="font-semibold text-white">{char.name}</span>
            </p>
            <p className="mt-1 text-xs text-zinc-500">via {info.name} · say something better than “hey”</p>
          </div>
        )}
        {rows}
        {typing && (
          <div className="mt-2.5 flex items-end gap-1.5">
            <Avatar name={char.name} src={char.avatar} enlarge={false} className="h-7 w-7 shrink-0 rounded-full" textClass="text-[11px]" />
            <div className="rounded-[20px] rounded-bl-[6px] border border-white/[0.05] bg-white/[0.075] px-3 py-2">
              <SparkTypingDots />
            </div>
          </div>
        )}
      </div>

      {/* composer */}
      <div className="safe-bottom shrink-0 border-t border-white/[0.07] bg-[#0c0c17]/95 px-2.5 pt-2 pb-2 backdrop-blur">
        {sheet && (
          <div className="anim-rise mb-2 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-medium tracking-wide text-zinc-400 uppercase">
              {sheet === 'photo' ? <ImageIcon size={13} /> : <Mic size={13} />}
              {sheet === 'photo' ? 'Send an imagined photo' : 'Send an imagined voice note'}
              <button
                type="button"
                aria-label="Close attachment panel"
                onClick={() => setSheet(null)}
                className="ml-auto text-[11px] text-zinc-500 normal-case hover:text-zinc-200"
              >
                Cancel
              </button>
            </div>
            <textarea
              value={mediaText}
              onChange={(e) => setMediaText(e.target.value)}
              rows={2}
              aria-label={sheet === 'photo' ? 'Photo description' : 'Voice note transcript'}
              placeholder={
                sheet === 'photo'
                  ? 'What does it show? e.g. my cat asleep on a stack of books'
                  : 'What do you say out loud? e.g. okay so I may have been thinking about you'
              }
              className="w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[13px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/20"
              style={{ resize: 'none' }}
            />
            {sheet === 'photo' ? (
              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                aria-label="Photo caption"
                placeholder="Caption (optional)"
                className="mt-2 h-9 w-full rounded-xl border border-white/10 bg-black/25 px-3 text-[12.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/20"
              />
            ) : (
              <div className="mt-2 flex items-center gap-2 text-[11.5px] text-zinc-400">
                <span>Length</span>
                <NumInput value={sec} onCommit={setSec} min={3} max={60} ariaLabel="Voice note seconds" className="w-16" />
                <span>seconds</span>
              </div>
            )}
            <button
              type="button"
              disabled={!mediaText.trim()}
              onClick={submitMedia}
              className="tap-highlight mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-[12.5px] font-semibold text-white disabled:opacity-35"
              style={{ background: SKIN_GRADIENT[skin] }}
            >
              <Send size={13} /> {sheet === 'photo' ? 'Send photo' : 'Send voice note'}
            </button>
          </div>
        )}

        {emojiOpen && (
          <div className="mb-2 flex flex-wrap gap-1 rounded-2xl border border-white/10 bg-white/[0.05] p-1.5">
            {EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={`Insert ${e}`}
                onClick={() => {
                  setText((t) => t + e);
                  inputRef.current?.focus();
                }}
                className="grid h-9 w-9 place-items-center rounded-xl text-lg hover:bg-white/10"
              >
                {e}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <IconButton label="Send a photo" active={sheet === 'photo'} onClick={() => setSheet((s) => (s === 'photo' ? null : 'photo'))}>
            <ImageIcon size={18} />
          </IconButton>
          <IconButton label="Send a voice note" active={sheet === 'voice'} onClick={() => setSheet((s) => (s === 'voice' ? null : 'voice'))}>
            <Mic size={18} />
          </IconButton>
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitText();
              }
            }}
            aria-label="Message"
            placeholder="Message…"
            autoComplete="off"
            className="h-10 min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.06] px-3.5 text-[13.5px] text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/25"
          />
          <IconButton label="Emoji" active={emojiOpen} onClick={() => setEmojiOpen((v) => !v)}>
            <Smile size={18} />
          </IconButton>
          <button
            type="button"
            aria-label="Send"
            title="Send"
            disabled={!text.trim()}
            onClick={submitText}
            className="tap-highlight grid h-10 w-10 shrink-0 place-items-center rounded-full text-white shadow-md disabled:opacity-35"
            style={{ background: SKIN_GRADIENT[skin] }}
          >
            <Send size={16} />
          </button>
        </div>
      </div>

      {statusOpen && <SparkStatusSheet chatId={chatId} onClose={() => setStatusOpen(false)} />}

      {photoView && (
        <div
          className="absolute inset-0 z-40 flex flex-col bg-black/92 backdrop-blur-md"
          data-testid="spark-photo-viewer"
          onClick={() => setPhotoView(null)}
        >
          <button
            type="button"
            aria-label="Close photo viewer"
            onClick={() => setPhotoView(null)}
            className="absolute top-3 right-3 z-10 grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-black/55 text-white hover:bg-black/80"
          >
            <X size={17} />
          </button>
          <div className="scroll-thin m-auto w-full max-w-[440px] overflow-y-auto px-5 py-10" onClick={(e) => e.stopPropagation()}>
            <SparkPhotoBubble media={photoView} big />
            <p className="mt-3 text-center text-[11px] leading-relaxed text-zinc-500">
              Imagined snap — rendered in HTML from the description above.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
