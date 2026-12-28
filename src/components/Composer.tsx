import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { BookOpen, ScrollText, Send, Square, Wand2 } from 'lucide-react';
import { visibleHistory } from '../lib/chat';
import { getPreset } from '../lib/presets';
import { buildPrompt } from '../lib/prompt';
import { recapSplit } from '../lib/summarize';
import { cx, formatContext } from '../lib/util';
import { useLibrary } from '../store/library';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { IconButton } from './ui';

const WIDTH: Record<string, string> = {
  narrow: 'max-w-2xl',
  comfortable: 'max-w-3xl',
  wide: 'max-w-5xl',
};

export function Composer() {
  const chat = useLibrary((s) => s.chats.find((c) => c.id === s.activeChatId));
  const char = useLibrary((s) => s.cards.find((c) => c.id === s.activeCharId));
  const generating = useLibrary((s) => s.generating);
  const send = useLibrary((s) => s.send);
  const stop = useLibrary((s) => s.stop);
  const impersonate = useLibrary((s) => s.impersonate);

  const draft = useUi((s) => s.draft);
  const setDraft = useUi((s) => s.setDraft);
  const openSheet = useUi((s) => s.openSheet);

  const settings = useSettings();
  const preset = getPreset(settings);
  const userName = settings.userName.trim() || 'Traveler';
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Auto-grow the textarea up to 200px.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(200, Math.max(46, ta.scrollHeight))}px`;
  }, [draft]);

  const recapOn = settings.extensions.summarize.enabled;
  const recapsList = chat?.recaps ?? [];
  const recapsCovered = recapsList.reduce((n, r) => n + (Number(r.covered) || 0), 0);
  const recapsStale = recapsList.some((r) => r.stale);

  const stats = useMemo(() => {
    if (!chat || !char) return null;
    try {
      const { kept, summary } = recapSplit(chat, recapOn);
      const history = visibleHistory(kept);
      if (draft.trim()) history.push({ role: 'user', content: draft.trim() });
      return buildPrompt({ char, history, settings, preset, summary: summary ? { text: summary } : undefined }).stats;
    } catch {
      return null;
    }
  }, [chat, char, draft, settings, preset, recapOn]);

  const submit = () => {
    const text = draft.trim();
    if (!text || generating) return;
    setDraft('');
    void send(text);
    useUi.getState().requestScrollToBottom();
    requestAnimationFrame(() => taRef.current?.focus());
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    if (settings.enterToSend && !coarse) {
      e.preventDefault();
      submit();
    }
  };

  if (!chat || !char) return null;

  const overBudget = !!stats && stats.budget > 0 && stats.promptTokens > stats.budget;

  return (
    <div className="glass-strong safe-bottom relative z-10 shrink-0 border-t border-white/[0.06] px-3 pt-2.5 pb-2.5 sm:px-4">
      <div className={cx('mx-auto w-full', WIDTH[settings.theme.chatWidth])}>
        <div className="flex items-end gap-1.5 rounded-[26px] border border-white/10 bg-white/[0.05] p-1.5 transition focus-within:border-white/20 focus-within:bg-white/[0.07]">
          <IconButton
            label={`Impersonate — draft a reply as ${userName}`}
            title={`Impersonate — let the model write your next line`}
            disabled={generating}
            onClick={() => void impersonate()}
            className="mb-0.5 h-10 w-10"
          >
            <Wand2 size={17} />
          </IconButton>

          <textarea
            ref={taRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={`Write as ${userName}…`}
            aria-label="Message"
            className="scroll-thin max-h-[200px] min-h-[46px] flex-1 resize-none bg-transparent px-1 py-3 text-[15px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 outline-none"
          />

          {generating ? (
            <button
              type="button"
              onClick={stop}
              aria-label="Stop generating"
              title="Stop generating"
              className="tap-highlight mb-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20"
            >
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!draft.trim()}
              aria-label="Send message"
              title="Send"
              className="gradient-accent glow-accent tap-highlight mb-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full text-white disabled:opacity-30 disabled:shadow-none"
            >
              <Send size={16} />
            </button>
          )}
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-3 px-2 text-[10px] text-zinc-500">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => openSheet('settings', 'prompt')}
              title="Preset, prompt & rules"
              className="inline-flex min-w-0 items-center gap-1 truncate hover:text-zinc-300"
            >
              <ScrollText size={11} className="text-accent shrink-0" />
              <span className="truncate">{preset.name}</span>
            </button>
            {recapOn && recapsList.length > 0 && (
              <button
                type="button"
                onClick={() => openSheet('settings', 'extensions')}
                title={`Story recap: ${recapsList.length} recap${recapsList.length === 1 ? '' : 's'} standing in for ${recapsCovered} older message${recapsCovered === 1 ? '' : 's'}${recapsStale ? ' (outdated — update it in Extensions)' : ''}`}
                className={cx(
                  'inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] hover:text-white',
                  recapsStale
                    ? 'border-amber-400/30 bg-amber-400/10 text-amber-200'
                    : 'border-white/10 bg-white/[0.04] text-zinc-400',
                )}
              >
                <BookOpen size={10} className="text-accent" /> recap {recapsList.length}
              </button>
            )}
            {stats && stats.loreMatched.length > 0 && (
              <span className="hidden truncate sm:inline" title={stats.loreMatched.join(', ')}>
                · lore {stats.loreMatched.length}
              </span>
            )}
            {stats && stats.dropped > 0 && (
              <span className="hidden truncate text-amber-400/80 sm:inline" title="Older messages were trimmed to fit the context budget">
                · trimmed {stats.dropped}
              </span>
            )}
          </div>
          {stats && (
            <span
              title="Estimated prompt tokens / context budget"
              className={cx('shrink-0 font-mono tabular-nums', overBudget ? 'text-amber-400' : 'text-zinc-500')}
            >
              ~{stats.promptTokens.toLocaleString()} / {settings.contextTokens > 0 ? formatContext(settings.contextTokens) : '∞'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
