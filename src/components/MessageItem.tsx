import { useMemo, useState } from 'react';
import { BookmarkPlus, BookOpen, Brain, Check, ChevronLeft, ChevronRight, Copy, Eye, Ghost, MessageCircle, Pencil, Play, RefreshCw, Sparkles, Trash2, Wind, X } from 'lucide-react';
import type { Character, ChatMessage, InnerSelfPost, ThemeSettings } from '../types';
import { renderMessageHtml } from '../lib/markdown';
import { effectiveInnerSelves } from '../lib/innerself';
import { formatThoughtsHtml } from '../lib/thoughts';
import { cx, formatTime } from '../lib/util';
import { useLibrary } from '../store/library';
import { useUi } from '../store/ui';
import { Avatar, TypingDots } from './ui';
import { shortModel } from './ChatHeader';

const BUBBLE_CLASS: Record<ThemeSettings['bubble'], string> = {
  glass: 'bubble-glass',
  flat: 'bubble-flat',
  bordered: 'bubble-bordered',
};

function ActionBtn({
  label,
  onClick,
  danger,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'grid h-8 w-8 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/10 hover:text-zinc-200 disabled:opacity-30 disabled:hover:bg-transparent',
        danger && 'hover:bg-rose-500/15 hover:text-rose-300',
      )}
    >
      {children}
    </button>
  );
}


const INNER_PRESENCE: Record<InnerSelfPost['presence'], { label: string; Icon: typeof Ghost }> = {
  speak: { label: 'telepathic', Icon: MessageCircle },
  act: { label: 'acts', Icon: Sparkles },
  watch: { label: 'watches', Icon: Eye },
  wander: { label: 'wanders off', Icon: Wind },
};

/** One inner-self beat: a colored bubble under the reply, no popup. */
function InnerBubble({ post }: { post: InnerSelfPost }) {
  const color = post.color || '#c084fc';
  const meta = INNER_PRESENCE[post.presence] ?? INNER_PRESENCE.act;
  const Icon = meta.Icon;
  return (
    <div
      data-testid="inner-bubble"
      className="relative overflow-hidden rounded-2xl border px-3 py-2 sm:px-3.5 sm:py-2.5"
      style={{
        borderColor: `${color}55`,
        background: `linear-gradient(135deg, ${color}1c, ${color}08 45%, rgba(255,255,255,0.02) 100%)`,
      }}
    >
      <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: color }} aria-hidden />
      <div className="mb-1 flex flex-wrap items-center gap-1.5 pl-1 text-[11px]">
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full" style={{ background: `${color}2e`, color }}>
          <Ghost size={11} />
        </span>
        <span className="font-semibold tracking-tight" style={{ color }}>
          {post.name}
        </span>
        <span
          className="inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[9.5px] font-medium tracking-wide uppercase"
          style={{ borderColor: `${color}44`, color }}
        >
          <Icon size={9} /> {meta.label}
        </span>
        {post.tookOver && (
          <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-1.5 py-px text-[9.5px] font-medium text-amber-200">
            took over
          </span>
        )}
        <span className="ml-auto hidden items-center gap-1 text-[9.5px] tracking-wide text-zinc-600 uppercase sm:inline-flex">
          inner self
        </span>
      </div>
      <div className="space-y-1 pl-1">
        {post.actions && <p className="text-[12.5px] leading-relaxed text-zinc-300 italic">{post.actions}</p>}
        {post.speech && (
          <p className="text-[12.5px] leading-relaxed font-medium" style={{ color: `${color}` }}>
            “{post.speech}”
          </p>
        )}
      </div>
    </div>
  );
}

/** The character's private thoughts (Thoughts extension): a soft, dreamy bubble under the reply. */
function ThoughtsBubble({ charName, text }: { charName: string; text: string }) {
  return (
    <div className="anim-rise mt-2 flex" data-testid="thought-bubble">
      <div className="relative max-w-full rounded-2xl rounded-tl-md border border-violet-300/20 bg-gradient-to-br from-violet-400/[0.14] via-fuchsia-400/[0.05] to-transparent px-3.5 py-2.5">
        <span
          aria-hidden
          className="absolute -top-1.5 left-2.5 grid grid-cols-2 gap-0.5 opacity-60"
        >
          <i className="col-span-2 h-1.5 w-1.5 rounded-full bg-violet-200/60" />
          <i className="h-1 w-1 rounded-full bg-violet-200/50" />
          <i className="h-1 w-1 rounded-full bg-violet-200/35" />
        </span>
        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-violet-200/85 uppercase">
          <Brain size={11} /> {charName}’s thoughts
          <span className="ml-auto pl-3 font-normal tracking-normal text-zinc-600 normal-case">private</span>
        </div>
        <p
          className="text-[12.5px] leading-relaxed text-zinc-300 italic [&_strong]:font-semibold [&_strong]:text-zinc-100"
          dangerouslySetInnerHTML={{ __html: formatThoughtsHtml(text) }}
        />
      </div>
    </div>
  );
}

/** Embedded images (markdown or <img> inside card text) open in the lightbox when tapped. */
function enlargeEmbeddedImage(e: React.MouseEvent<HTMLDivElement>): void {
  const el = e.target as HTMLElement | null;
  if (el && el.tagName === 'IMG') {
    const img = el as HTMLImageElement;
    e.stopPropagation();
    useUi.getState().openLightbox({ name: img.alt || 'Image', src: img.currentSrc || img.src });
  }
}

/** Small marker on bubbles whose text is folded into the story recap (hidden from the prompt). */
function RecapBadge({ align = 'left' }: { align?: 'left' | 'right' }) {
  return (
    <span
      title="Covered by the story recap — this message is no longer sent to the model; the recap replaces it."
      className={cx(
        'inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-1.5 py-px text-[10px] text-zinc-500',
        align === 'right' && 'order-first',
      )}
    >
      <BookOpen size={10} />
      In recap
    </span>
  );
}

export function MessageItem({
  msg,
  char,
  userName,
  userAvatar,
  theme,
  isLast,
  isGreeting = false,
  pendingAny,
  onRegenerate,
  onContinue,
  inRecap = false,
}: {
  msg: ChatMessage;
  char: Character;
  userName: string;
  userAvatar?: string;
  theme: ThemeSettings;
  isLast: boolean;
  /** First message of the chat and written by the character: swipes are openings, not regenerations. */
  isGreeting?: boolean;
  pendingAny: boolean;
  onRegenerate: () => void;
  onContinue: () => void;
  /** Summarized into the story recap — not sent to the model verbatim any more. */
  inRecap?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(msg.content);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showReasoning, setShowReasoning] = useState(false);

  const html = useMemo(() => {
    // colours + display names for the inline inner-self markup ({{inner:Name}}...{{/inner}}): card definitions
    // first (name and id both resolve to the inner self), then whatever the inner pass recorded on this message
    const colors: Record<string, string> = {};
    const names: Record<string, string> = {};
    const add = (name: string, color: string, id?: string) => {
      if (!name) return;
      colors[name.toLowerCase()] = color;
      names[name.toLowerCase()] = name;
      if (id) {
        colors[id.toLowerCase()] = color;
        names[id.toLowerCase()] = name;
      }
    };
    for (const d of effectiveInnerSelves(char)) add(d.name, d.color, d.id);
    for (const p of msg.inner?.posts ?? []) add(p.name, p.color, p.selfId);
    return renderMessageHtml(msg.content, { char: char.name, user: userName }, msg.id, {
      innerColors: colors,
      innerNames: names,
    });
  }, [msg.content, msg.id, msg.inner, char, userName]);

  // when the reply already carries inline inner-self markup, the separate bubbles would duplicate it
  const hasInlineInner = /\{\{\s*inner\s*[:\|]?/i.test(msg.content);

  const isUser = msg.role === 'user';
  const swipeCount = msg.swipes?.length ?? 0;
  const swipeIdx = msg.swipeIndex ?? 0;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1300);
    } catch {
      useUi.getState().toast('Clipboard is not available in this browser.', 'info');
    }
  };

  const startEdit = () => {
    setEditText(msg.content);
    setEditing(true);
  };

  const saveEdit = () => {
    const next = editText.trim();
    if (next && next !== msg.content) useLibrary.getState().editMessage(msg.id, next);
    setEditing(false);
  };

  const doDelete = () => {
    useLibrary.getState().deleteMessage(msg.id);
  };

  // Greeting: extra openings generated with "New opening" (or edited greets) can be written back to the card.
  const chatOpenings = (msg.swipes && msg.swipes.length ? msg.swipes : [msg.content]).map((s) => s.trim()).filter(Boolean);
  const cardOpenings = [char.firstMes, ...char.alternateGreetings].map((s) => (s ?? '').trim()).filter(Boolean);
  const openingsDiffer =
    isGreeting && chatOpenings.length > 0 && (chatOpenings.length !== cardOpenings.length || chatOpenings.some((s, i) => s !== cardOpenings[i]));

  const saveOpenings = async () => {
    if (chatOpenings.length === 0) return;
    await useLibrary.getState().updateCard(char.id, { firstMes: chatOpenings[0], alternateGreetings: chatOpenings.slice(1) });
    useUi.getState().toast(`Saved ${chatOpenings.length} opening${chatOpenings.length === 1 ? '' : 's'} to ${char.name}’s card.`, 'ok');
  };

  /* ---------------- editing ---------------- */
  if (editing) {
    return (
      <div className={cx('anim-rise flex gap-2.5 sm:gap-4', isUser && 'justify-end')}>
        {!isUser && theme.showAvatars && (
          <Avatar
            name={char.name}
            src={char.avatar}
            title={char.name}
            className="mt-5 h-8 w-8 rounded-xl sm:h-9 sm:w-9"
            textClass="text-sm sm:text-base"
          />
        )}
        <div className={cx('min-w-0', isUser ? 'w-full max-w-[86%] sm:max-w-[80%]' : 'flex-1')}>
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            autoFocus
            rows={Math.min(18, Math.max(4, editText.split('\n').length + 2))}
            className="scroll-thin w-full resize-y rounded-2xl border border-white/15 bg-black/40 px-4 py-3 text-[15px] leading-relaxed text-zinc-100 outline-none focus:border-accent-soft"
          />
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={saveEdit}
              className="gradient-accent tap-highlight inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-white"
            >
              <Check size={14} /> Save
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="tap-highlight inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs text-zinc-300 hover:bg-white/5"
            >
              <X size={14} /> Cancel
            </button>
            <span className="ml-auto text-[10px] text-zinc-500">Editing changes this message only</span>
          </div>
        </div>
        {isUser && theme.showAvatars && (
          <Avatar
            name={userName}
            src={userAvatar}
            title={userName}
            className="mt-5 h-8 w-8 rounded-xl sm:h-9 sm:w-9"
            textClass="text-sm sm:text-base"
          />
        )}
      </div>
    );
  }

  /* ---------------- user message ---------------- */
  if (isUser) {
    return (
      <div className="msg-row msg-row-user group anim-rise flex justify-end gap-2.5 sm:gap-4">
        <div className="msg-body min-w-0 max-w-[84%] sm:max-w-[80%]">
          <div className="msg-meta mb-1 flex items-center justify-end gap-2 px-1 text-[11px] text-zinc-500">
            {inRecap && <RecapBadge align="right" />}
            {theme.showTimestamps && <span>{formatTime(msg.createdAt)}</span>}
            <span className="font-medium text-zinc-400">{userName}</span>
          </div>
          <div className={cx('bubble-user rounded-2xl rounded-tr-md px-4 py-2.5 sm:px-5 sm:py-3', inRecap && 'opacity-[0.78] saturate-[0.85]')}>
            <div className="prose-rp" onClick={enlargeEmbeddedImage} dangerouslySetInnerHTML={{ __html: html }} />
          </div>
          <div className="mt-1 flex items-center justify-end gap-0.5 msg-actions transition">
            <ActionBtn label="Copy message" onClick={() => void copy()}>
              {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            </ActionBtn>
            <ActionBtn label="Edit message" onClick={startEdit}>
              <Pencil size={14} />
            </ActionBtn>
            {confirmDelete ? (
              <span className="ml-1 inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[11px] text-rose-200">
                Delete?
                <button type="button" onClick={doDelete} className="rounded px-1 font-medium hover:bg-rose-500/30">
                  Yes
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded px-1 hover:bg-white/10">
                  No
                </button>
              </span>
            ) : (
              <ActionBtn label="Delete message" danger onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} />
              </ActionBtn>
            )}
          </div>
        </div>
        {theme.showAvatars && (
          <Avatar
            name={userName}
            src={userAvatar}
            title={userName}
            className="mt-5 h-8 w-8 rounded-xl sm:h-9 sm:w-9"
            textClass="text-sm sm:text-base"
          />
        )}
      </div>
    );
  }

  /* ---------------- assistant message ---------------- */
  const streaming = !!msg.pending;
  return (
    <div className="msg-row msg-row-char group anim-rise flex gap-2.5 sm:gap-4">
      {theme.showAvatars && (
        <Avatar
          name={char.name}
          src={char.avatar}
          title={char.name}
          className="mt-5 h-8 w-8 rounded-xl sm:h-9 sm:w-9"
          textClass="text-sm sm:text-base"
        />
      )}
      <div className="msg-body min-w-0 flex-1">
        <div className="msg-meta mb-1 flex flex-wrap items-center gap-2 px-1 text-[11px]">
          <span className="font-medium text-zinc-300">{char.name}</span>
          {inRecap && <RecapBadge />}
          {theme.showTimestamps && <span className="text-zinc-500">{formatTime(msg.createdAt)}</span>}
          {msg.meta?.model && <span className="hidden text-zinc-600 sm:inline">· {shortModel(msg.meta.model)}</span>}
        </div>

        {theme.showReasoning && msg.reasoning && (
          <>
            <button
              type="button"
              onClick={() => setShowReasoning((v) => !v)}
              className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-400 transition hover:text-zinc-200"
            >
              <Brain size={12} className="text-accent" />
              {streaming ? 'Thinking…' : showReasoning ? 'Hide reasoning' : 'Show reasoning'}
            </button>
            {showReasoning && (
              <div className="scroll-thin mb-2 max-h-56 overflow-y-auto rounded-xl border border-white/[0.07] bg-black/30 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-zinc-400">
                {msg.reasoning}
              </div>
            )}
          </>
        )}

        <div
          className={cx(
            'bubble-ai rounded-2xl rounded-tl-md px-4 py-3 sm:px-5 sm:py-3.5',
            BUBBLE_CLASS[theme.bubble],
            'max-w-full',
            inRecap && 'opacity-[0.78] saturate-[0.85]',
          )}
        >
          {msg.revealing ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400" data-testid="inner-reveal">
              <TypingDots />
              <span className="italic">{char.name}’s inner self is stirring…</span>
              <button
                type="button"
                onClick={() => useLibrary.getState().revealNow(msg.id)}
                className="ml-auto shrink-0 rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/15 active:scale-95"
              >
                Show now
              </button>
            </div>
          ) : streaming && !msg.content ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <TypingDots />
              <span>{char.name} is writing…</span>
            </div>
          ) : msg.content ? (
            <div
              className={cx('prose-rp', streaming && 'caret-blink')}
              onClick={enlargeEmbeddedImage}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          ) : (
            <p className="text-xs text-zinc-500 italic">No reply yet.</p>
          )}

          {msg.error && (
            <div className="mt-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-200">
              <span className="font-medium">Generation failed:</span> {msg.error}
            </div>
          )}
        </div>

        {!streaming && !msg.revealing && (
          <div className="mt-1.5 flex flex-wrap items-center gap-0.5 msg-actions transition">
            <ActionBtn label="Copy message" onClick={() => void copy()}>
              {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            </ActionBtn>
            <ActionBtn label="Edit message" onClick={startEdit}>
              <Pencil size={14} />
            </ActionBtn>
            <ActionBtn
              label={isGreeting ? 'New opening (new swipe)' : 'Regenerate (new swipe)'}
              onClick={onRegenerate}
              disabled={pendingAny}
            >
              <RefreshCw size={14} />
            </ActionBtn>
            {isLast && msg.content && (
              <ActionBtn label="Continue this reply" onClick={onContinue} disabled={pendingAny}>
                <Play size={14} />
              </ActionBtn>
            )}
            {(swipeCount > 1 || isLast) && (
              <span
                className="mx-1 inline-flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.04] px-0.5 py-0.5 text-[11px] text-zinc-400"
                title={
                  isGreeting
                    ? 'Swipe between openings'
                    : swipeCount > 1
                      ? 'Swipe between replies — right at the end writes a new one'
                      : 'Swipe right for a new reply'
                }
              >
                <button
                  type="button"
                  aria-label="Previous swipe"
                  disabled={swipeCount < 2 || pendingAny}
                  onClick={() => useLibrary.getState().swipe(msg.id, -1)}
                  className="grid h-6 w-6 place-items-center rounded-full hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <ChevronLeft size={13} />
                </button>
                <span className="min-w-8 text-center tabular-nums">
                  {swipeIdx + 1} / {Math.max(1, swipeCount)}
                </span>
                <button
                  type="button"
                  aria-label="Next swipe"
                  disabled={pendingAny}
                  onClick={() => useLibrary.getState().swipe(msg.id, 1)}
                  className="grid h-6 w-6 place-items-center rounded-full hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <ChevronRight size={13} />
                </button>
              </span>
            )}
            {openingsDiffer && (
              <ActionBtn label="Save these openings to the character card" onClick={() => void saveOpenings()}>
                <BookmarkPlus size={14} />
              </ActionBtn>
            )}
            {confirmDelete ? (
              <span className="ml-1 inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[11px] text-rose-200">
                Delete?
                <button type="button" onClick={doDelete} className="rounded px-1 font-medium hover:bg-rose-500/30">
                  Yes
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded px-1 hover:bg-white/10">
                  No
                </button>
              </span>
            ) : (
              <ActionBtn label="Delete message" danger onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} />
              </ActionBtn>
            )}
            {msg.meta?.durationMs !== undefined && (
              <span className="ml-auto hidden pr-1 text-[10px] text-zinc-600 sm:inline">
                {(msg.meta.durationMs / 1000).toFixed(1)}s
                {msg.meta.lore?.length ? ` · lore ${msg.meta.lore.length}` : ''}
                {msg.meta.preset ? ` · ${msg.meta.preset}` : ''}
              </span>
            )}
          </div>
        )}
        {!msg.revealing && !streaming && msg.thoughts?.trim() && <ThoughtsBubble charName={char.name} text={msg.thoughts} />}
        {!msg.revealing && !hasInlineInner && msg.inner && msg.inner.posts.length > 0 && (
          <div className="anim-rise mt-2 space-y-1.5" data-testid="inner-bubbles">
            {msg.inner.posts.map((p, i) => (
              <InnerBubble key={`${p.selfId}-${i}`} post={p} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
