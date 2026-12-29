import { create } from 'zustand';
import type { Character, Chat, ChatMessage, ChatRecap, PromptStats, TrackValue } from '../types';
import { blankCharacter, emptyLorebook } from '../lib/card';
import { createChat, syncChatGreetings, visibleHistory } from '../lib/chat';
import { dbClear, dbDelete, dbDeleteMany, dbGetAll, dbPut } from '../lib/db';
import { generateReply, reasoningHeadroom, resolveTarget } from '../lib/llm';
import { fixFormatting } from '../lib/formatfix';
import { getPreset } from '../lib/presets';
import { buildPrompt, type HistoryTurn } from '../lib/prompt';
import { planRecapGroups, recapEligible, recapSplit, recapsPromptText, clampSummarize, summarizeMessages } from '../lib/summarize';
import {
  buildStatsUpdateMessages,
  parseStatsUpdate,
  statsBlock,
  statsTranscript,
  type StatsKind,
} from '../lib/stats';
import { errorMessage, isAbortError, truncate, uid } from '../lib/util';
import { effectiveInnerSelves, generateInner, innerPassHasActivity, rollInnerAppearance, stateBeforeMessage } from '../lib/innerself';
import { generateThoughts, thoughtsInputFrom, worldSettingForThoughts } from '../lib/thoughts';
import { powersForThoughts } from '../lib/powers';
import { buildSeductionBlock, fallbackScheme, planSeduction, seedScheme } from '../lib/seduction';
import type { InnerSelfMessageData, InnerSelfState } from '../types';
import { useSettings } from './settings';
import { useUi } from './ui';

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function patchChat(chats: Chat[], chatId: string, fn: (c: Chat) => Chat): Chat[] {
  return chats.map((c) => (c.id === chatId ? fn(c) : c));
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleSave(chatId: string, immediate = false): void {
  const existing = saveTimers.get(chatId);
  if (existing) clearTimeout(existing);
  if (immediate) {
    saveTimers.delete(chatId);
    void persistChat(chatId);
    return;
  }
  saveTimers.set(
    chatId,
    setTimeout(() => {
      saveTimers.delete(chatId);
      void persistChat(chatId);
    }, 350),
  );
}

async function persistChat(chatId: string): Promise<void> {
  const chat = useLibrary.getState().chats.find((c) => c.id === chatId);
  if (!chat) return;
  try {
    await dbPut('chats', chat);
  } catch (err) {
    console.error('Failed to save chat', err);
  }
}

function setMessage(chatId: string, msgId: string, fn: (m: ChatMessage) => ChatMessage): void {
  useLibrary.setState((s) => ({
    chats: patchChat(s.chats, chatId, (c) => ({
      ...c,
      updatedAt: Date.now(),
      messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)),
    })),
  }));
}

function removeMessage(chatId: string, msgId: string): void {
  useLibrary.setState((s) => ({
    chats: patchChat(s.chats, chatId, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== msgId) })),
  }));
}

/* ------------------------------------------------------------------ */
/* summarize extension helpers                                         */
/* ------------------------------------------------------------------ */

interface PromptContext {
  history: HistoryTurn[];
  summary?: { text: string };
  /** Live state blocks of the RPG stats / Chat tracker / Seduction extensions (depth-0 injections). */
  state?: { rpg?: string; tracker?: string; scheme?: string };
}

/** The effective seduction campaign state of a chat (its saved plan, or an instant code seed). */
function effectiveScheme(chat: Chat, charName: string, userName: string): { block: string; state: ReturnType<typeof seedScheme> } | null {
  const st = useSettings.getState();
  const cfg = st.extensions.seduction;
  if (!cfg?.enabled) return null;
  const state = chat.scheme ?? seedScheme(cfg, chat.rpg as unknown as Record<string, unknown>);
  return { block: buildSeductionBlock(state, cfg, charName, userName), state };
}

/**
 * History for the prompt. When the Summarize extension is on and the chat has a recap, every message
 * up to and including the recap's anchor message is dropped from the history and the recap is sent
 * instead (buildPrompt puts it right before the oldest kept message).
 */
function promptContext(chat: Chat, upto: ChatMessage[]): PromptContext {
  const st = useSettings.getState();
  const cfg = st.extensions.summarize;
  const { kept, summary } = recapSplit({ ...chat, messages: upto }, !!cfg?.enabled);
  const char = useLibrary.getState().cards.find((c) => c.id === chat.characterId);
  const charName = char?.name || 'Character';
  const userName = st.userName.trim() || 'Traveler';
  const rpg = statsBlock('rpg', st.extensions.rpg, chat.rpg, charName, userName);
  const tracker = statsBlock('tracker', st.extensions.tracker, chat.tracker, charName, userName);
  const scheme = effectiveScheme(chat, charName, userName)?.block ?? '';
  const state = rpg || tracker || scheme ? { rpg: rpg || undefined, tracker: tracker || undefined, scheme: scheme || undefined } : undefined;
  return {
    history: visibleHistory(kept),
    summary: summary ? { text: summary } : undefined,
    state,
  };
}

interface LegacySummary {
  text?: string;
  lastId?: string;
  covered?: number;
  updatedAt?: number;
  stale?: boolean;
}

/** Older chats stored one `summary`; convert it to the numbered recap list on load. */
function normalizeChatRecaps(chat: Chat): Chat {
  const legacy = (chat as Chat & { summary?: LegacySummary }).summary;
  if (!legacy) return chat;
  const { summary: _drop, ...rest } = chat as Chat & { summary?: LegacySummary };
  if (rest.recaps && rest.recaps.length > 0) return rest;
  const text = String(legacy.text ?? '');
  if (!text.trim() || !legacy.lastId) return rest;
  return {
    ...rest,
    recaps: [
      {
        id: 'recap_legacy',
        text,
        lastId: legacy.lastId,
        covered: Number(legacy.covered) || 0,
        createdAt: Number(legacy.updatedAt) || Date.now(),
        stale: !!legacy.stale,
      },
    ],
  };
}

/** Edits / deletes inside the covered range mark the affected recap (and every later one) outdated. */
function markRecapStale(chat: Chat, messageIndex: number): Chat {
  const recaps = chat.recaps;
  if (!recaps || recaps.length === 0 || messageIndex < 0) return chat;
  let changed = false;
  const next = recaps.map((r) => {
    if (r.stale) return r;
    const anchor = chat.messages.findIndex((m) => m.id === r.lastId);
    if (anchor < 0 || messageIndex <= anchor) {
      changed = true;
      return { ...r, stale: true };
    }
    return r;
  });
  return changed ? { ...chat, recaps: next } : chat;
}

/**
 * Auto mode: if the extension is enabled and more messages than `threshold` are uncovered, fold the
 * oldest complete groups (groupSize messages each → one numbered recap per group) into the recap
 * before the reply is generated. Leftovers that don't fill a group wait for later messages.
 */
async function autoSummarize(chatId: string): Promise<void> {
  const cfg = useSettings.getState().extensions.summarize;
  if (!cfg?.enabled || !cfg.auto) return;
  // after a failed automatic recap, wait a few minutes instead of erroring on every single turn
  const blockedUntil = autoSummarizeBlocked.get(chatId);
  if (blockedUntil && Date.now() < blockedUntil) return;
  const chat = useLibrary.getState().chats.find((c) => c.id === chatId);
  if (!chat) return;
  const plan = planRecapGroups(chat, cfg);
  if (plan.uncovered <= clampSummarize(cfg).threshold) return;
  if (plan.groups.length === 0) return; // not enough old messages for a full group yet
  await useLibrary.getState().summarizeNow({ auto: true });
}

/** Until when automatic recaps are paused per chat after a failure (ms epoch). */
const autoSummarizeBlocked = new Map<string, number>();

/* ---------------- RPG stats / tracker auto update ---------------- */

const statsBusy: Record<StatsKind, boolean> = { rpg: false, tracker: false };

/**
 * Asks the extension's own connection profile to refresh one kind of state (rpg | tracker) from the
 * latest messages. Manual call (Update now) reports failures; auto mode stays silent.
 */
async function refreshStats(chatId: string, kind: StatsKind, opts: { auto?: boolean } = {}): Promise<boolean> {
  if (statsBusy[kind]) return false;
  const settings = useSettings.getState();
  const cfg = settings.extensions[kind];
  if (!cfg?.enabled) return false;
  const lib = useLibrary.getState();
  const chat = lib.chats.find((c) => c.id === chatId);
  const char = chat ? lib.cards.find((c) => c.id === chat.characterId) : undefined;
  if (!chat || !char) return false;
  const userName = settings.userName.trim() || 'Traveler';
  const transcript = statsTranscript(chat.messages, char.name, userName);
  if (!transcript) return false;

  statsBusy[kind] = true;
  useLibrary.setState((st) => ({ statsBusy: { ...st.statsBusy, [kind]: true } }));
  try {
    const messages = buildStatsUpdateMessages({
      kind,
      cfg,
      values: chat[kind],
      transcript,
      charName: char.name,
      userName,
    });
    const res = await generateReply(
      {
        ...settings,
        stream: false,
        // reasoning follows Settings → Generation (some models are required to think before answering);
        // thinking tokens count against max_tokens, so the allowance grows with the reasoning setting
        generation: {
          ...settings.generation,
          temperature: 0.2,
          topP: 0.9,
          maxTokens: Math.min(12000, 1100 + reasoningHeadroom(settings)),
          presencePenalty: 0,
          frequencyPenalty: 0,
        },
      },
      messages,
      { route: settings.taskRoutes?.[kind] ?? null },
    );
    const { values, changed } = parseStatsUpdate(res.content, cfg.fields, chat[kind]);
    const now = Date.now();
    useLibrary.setState((st) => ({
      chats: patchChat(st.chats, chatId, (c) =>
        kind === 'rpg' ? { ...c, rpg: values, rpgUpdatedAt: now } : { ...c, tracker: values, trackerUpdatedAt: now },
      ),
    }));
    scheduleSave(chatId, true);
    if (!opts.auto && changed.length === 0) {
      useUi.getState().toast('Nothing to update — the values already match the story.', 'info');
    }
    return true;
  } catch (err) {
    if (!opts.auto) useUi.getState().toast(`Could not update: ${errorMessage(err)}`, 'error');
    return false;
  } finally {
    statsBusy[kind] = false;
    useLibrary.setState((st) => ({ statsBusy: { ...st.statsBusy, [kind]: false } }));
  }
}

/** Called when a reply finishes: refresh whichever of the two extensions is on with auto mode. */
async function autoUpdateStats(chatId: string): Promise<void> {
  const st = useSettings.getState();
  for (const kind of ['rpg', 'tracker'] as const) {
    const cfg = st.extensions[kind];
    if (!cfg?.enabled || !cfg.auto) continue;
    try {
      await refreshStats(chatId, kind, { auto: true });
    } catch {
      /* automatic updates stay silent */
    }
  }
}

let abortController: AbortController | null = null;

/** Per-swipe inner-self data aligned with a message's swipes (legacy `inner` belongs to the current swipe). */
function innerArrayFor(msg: ChatMessage, len: number): (InnerSelfMessageData | null)[] {
  const cur = msg.swipeIndex ?? 0;
  return Array.from({ length: len }, (_, i) => msg.innerSwipes?.[i] ?? (msg.inner && i === cur ? msg.inner : null));
}

/** Messages where the user pressed "Show now" — the inner pass must not replace the stage-1 reply. */
const innerSkipped = new Set<string>();

/** Attaches the inner pass result: swaps in the rewritten reply (if any), stores inner data, releases the hold. */
function attachInner(chatId: string, msgId: string, data: InnerSelfMessageData): void {
  const skipped = innerSkipped.has(msgId);
  innerSkipped.delete(msgId);
  setMessage(chatId, msgId, (m) => {
    if (m.pending) return m; // a newer generation is already running for this message
    if (skipped) return m.revealing ? { ...m, revealing: false } : m; // "Show now" — keep the stage-1 reply
    const rewritten = data.reply?.trim() ?? '';
    const next: ChatMessage = { ...m, inner: data, revealing: false };
    if (rewritten) next.content = rewritten;
    if (Array.isArray(m.innerSwipes) || (m.swipes && m.swipes.length > 0)) {
      const len = Math.max(m.swipes?.length ?? 1, 1);
      const arr = innerArrayFor(m, len);
      const idx = Math.max(0, Math.min(len - 1, m.swipeIndex ?? 0));
      if (rewritten && m.swipes && m.swipes.length > 0) {
        const swipes = [...m.swipes];
        swipes[idx] = rewritten;
        next.swipes = swipes;
      }
      arr[idx] = data;
      next.innerSwipes = arr;
    }
    return next;
  });
  useLibrary.setState((s) => ({ chats: patchChat(s.chats, chatId, (c) => ({ ...c, updatedAt: Date.now() })) }));
  scheduleSave(chatId, true);
}

/** Per-swipe thoughts aligned with a message's swipes (legacy `thoughts` belongs to the current swipe). */
function thoughtsArrayFor(msg: ChatMessage, len: number): (string | null)[] {
  const cur = msg.swipeIndex ?? 0;
  return Array.from({ length: len }, (_, i) => msg.thoughtsSwipes?.[i] ?? (msg.thoughts && i === cur ? msg.thoughts : null));
}

/** Attaches private thoughts to a reply (skips if a newer generation or a different swipe replaced it). */
function attachThoughts(chatId: string, msgId: string, text: string, expectedReply: string): void {
  setMessage(chatId, msgId, (m) => {
    if (m.pending) return m;
    const current = m.swipes && m.swipes.length > 0 ? (m.swipes[m.swipeIndex ?? 0] ?? '') : m.content;
    if (current !== expectedReply) return m; // the reply changed meanwhile (regenerate / swipe) — drop stale thoughts
    const next: ChatMessage = { ...m, thoughts: text };
    if (Array.isArray(m.thoughtsSwipes) || (m.swipes && m.swipes.length > 0)) {
      const len = Math.max(m.swipes?.length ?? 1, 1);
      const arr = thoughtsArrayFor(m, len);
      arr[Math.max(0, Math.min(len - 1, m.swipeIndex ?? 0))] = text;
      next.thoughtsSwipes = arr;
    }
    return next;
  });
  useLibrary.setState((s) => ({ chats: patchChat(s.chats, chatId, (c) => ({ ...c, updatedAt: Date.now() })) }));
  scheduleSave(chatId, true);
}

/**
 * Thoughts extension: silently write {{char}}'s private thoughts for the reply that just settled
 * (uses the card + the user's persona profile). Best-effort: any failure leaves no bubble.
 */
async function writeThoughtsFor(chatId: string, msgId: string): Promise<void> {
  try {
    const settings = useSettings.getState();
    const cfg = settings.extensions.thoughts;
    if (!cfg?.enabled) return;
    const chat = useLibrary.getState().chats.find((c) => c.id === chatId);
    const msg = chat?.messages.find((m) => m.id === msgId);
    const char = chat ? useLibrary.getState().cards.find((c) => c.id === chat.characterId) : undefined;
    if (!chat || !msg || !char || msg.pending || msg.revealing) return;
    const idx = chat.messages.findIndex((m) => m.id === msgId);
    const reply = msg.swipes && msg.swipes.length > 0 ? (msg.swipes[msg.swipeIndex ?? 0] ?? '') : msg.content;
    if (!reply.trim()) return;
    const earlier = chat.messages.slice(0, idx < 0 ? undefined : idx).filter((m) => !m.hidden && !m.pending && m.content.trim());
    // only the last N messages of the scene (default 5) go with the thought request — enough to fit the moment
    const history = statsTranscript(earlier, char.name, settings.userName.trim() || 'Traveler', Math.max(1, Math.min(20, Math.round(Number(cfg.historyMessages) || 5))));
    const input = thoughtsInputFrom(
      char,
      settings.userName.trim() || 'Traveler',
      settings.userDescription ?? '',
      history,
      reply,
      cfg,
    );
    // the thoughts must know the always-true world setting and the active power rules (they can change
    // what the character thinks and feels)
    const sceneText = `${history}\n${reply}`;
    const text = await generateThoughts(settings, {
      ...input,
      worldSetting: worldSettingForThoughts(settings, char, sceneText),
      powers: powersForThoughts(settings.extensions.powers),
      stats: statsBlock('rpg', settings.extensions.rpg, chat.rpg, char.name, settings.userName.trim() || 'Traveler'),
      scheme: effectiveScheme(chat, char.name, settings.userName.trim() || 'Traveler')?.block,
    });
    attachThoughts(chatId, msgId, text, reply);
  } catch {
    /* thoughts are optional — stay silent on failure */
  }
}

/**
 * Seduction extension: after a reply, the strategist model plans the next move of {{char}}'s campaign
 * (own connection profile via taskRoutes.seduction). Code clamps the numbers and picks a fresh tactic
 * when the model fails, so the campaign always keeps moving.
 */
async function runSeductionPlanner(chatId: string): Promise<void> {
  try {
    const settings = useSettings.getState();
    const cfg = settings.extensions.seduction;
    if (!cfg?.enabled) return;
    const lib = useLibrary.getState();
    const chat = lib.chats.find((c) => c.id === chatId);
    const char = chat ? lib.cards.find((c) => c.id === chat.characterId) : undefined;
    if (!chat || !char) return;
    const userName = settings.userName.trim() || 'Traveler';
    const prev = chat.scheme ?? seedScheme(cfg, chat.rpg as unknown as Record<string, unknown>);
    const count = Math.max(3, Math.min(40, Math.round(Number(cfg.historyMessages) || 10)));
    const history = statsTranscript(chat.messages.filter((m) => !m.hidden && !m.pending && m.content.trim()), char.name, userName, count);
    let next = prev;
    try {
      next = await planSeduction(settings, {
        charName: char.name,
        charSummary: [char.description, char.personality, char.scenario].filter(Boolean).join(' ').slice(0, 1200),
        userName,
        userDescription: (settings.userDescription ?? '').slice(0, 800),
        goal: cfg.goal?.trim() || '',
        intensity: cfg.intensity,
        dark: cfg.dark,
        history,
        state: prev,
        stats: statsBlock('rpg', settings.extensions.rpg, chat.rpg, char.name, userName),
        prompt: cfg.prompt,
      });
    } catch {
      next = fallbackScheme(prev, cfg);
    }
    // the chat may have been deleted or reset while planning — only save if it still exists and has no newer plan
    const still = useLibrary.getState().chats.find((c) => c.id === chatId);
    if (!still) return;
    if (still.scheme && still.scheme.updatedAt > prev.updatedAt && still.scheme.source === 'ai') return;
    useLibrary.setState((st) => ({
      chats: patchChat(st.chats, chatId, (c) => ({ ...c, scheme: next })),
    }));
    scheduleSave(chatId, true);
  } catch {
    /* the campaign is optional — stay silent on failure */
  }
}

/** In-flight inner passes by message id (so "Show now" can cancel the rewrite). */
const innerAborts = new Map<string, AbortController>();

/**
 * Inner selves pass: called once the stage-1 reply is finished (and held behind `revealing`). The model
 * rewrites the reply with inner selves woven in; on success the rewritten reply replaces the stage-1 one.
 * On any failure or cancel the hold is released so the normal stage-1 reply shows, without inner bubbles.
 */
async function finalizeInner(
  chatId: string,
  msgId: string,
  charId: string,
  opts: { prior: Record<string, InnerSelfState>; reply: string; historyText: string },
): Promise<void> {
  const controller = new AbortController();
  innerAborts.get(msgId)?.abort();
  innerAborts.set(msgId, controller);
  // Never leave a reply stuck behind the loader forever: if the inner model hangs, reveal the stage-1 reply.
  const timeout = setTimeout(() => controller.abort(), 75_000);
  try {
    const settings = useSettings.getState();
    const cfg = settings.extensions.innerSelf;
    const char = useLibrary.getState().cards.find((c) => c.id === charId);
    if (!cfg?.enabled || !char) throw new Error('inner selves off');
    const defs = effectiveInnerSelves(char);
    const chatNow = useLibrary.getState().chats.find((c) => c.id === chatId);
    const baseInput = {
      charName: char.name,
      charSummary: [char.description, char.personality, char.scenario ? `Scenario: ${char.scenario}` : '']
        .filter(Boolean)
        .join(' ')
        .slice(0, 900),
      defs,
      prior: opts.prior,
      originalReply: opts.reply,
      history: opts.historyText,
      powers: powersForThoughts(settings.extensions.powers),
      stats: statsBlock('rpg', settings.extensions.rpg, chatNow?.rpg, char.name, settings.userName.trim() || 'Traveler'),
      ...(chatNow ? { scheme: effectiveScheme(chatNow, char.name, settings.userName.trim() || 'Traveler')?.block } : {}),
      userName: settings.userName.trim() || 'Traveler',
      cfg,
    };

    // Silent retries: a rewrite that comes back identical to the stage-1 reply or without any
    // {{inner:Name}} markup is not accepted — ask again (up to 3 attempts in total) with a correction
    // note explaining what was missing.
    let data: InnerSelfMessageData | null = null;
    let lastReason = '';
    for (let attempt = 1; attempt <= 3 && !data; attempt++) {
      if (controller.signal.aborted) throw new Error('aborted');
      try {
        const out = await generateInner(
          settings,
          {
            ...baseInput,
            retryNote:
              attempt > 1
                ? `RETRY NOTE (attempt ${attempt} of 3) — the previous answer was rejected: ${lastReason || 'it had no inner-self content'}. Fix it: return ONLY a JSON object whose "reply" is the full rewritten reply with at least one {{inner:Name}}...{{/inner}} segment woven mid-paragraph (use a display name from INNER SELVES above) and {{mind}}...{{/mind}} for {{char}}'s silent answer, plus "selves" with at least one entry with presence "speak" or "act" and non-empty actions/speech. Never return the stage-1 reply unchanged.`
                : undefined,
          },
          controller.signal,
        );
        if (innerPassHasActivity(out, opts.reply)) {
          data = out;
        } else {
          lastReason = 'the reply had no {{inner:Name}}...{{/inner}} segment and no inner posts (it was the stage-1 text, unchanged)';
        }
      } catch (e) {
        if (controller.signal.aborted) throw e;
        lastReason = e instanceof Error ? e.message : 'the request failed';
      }
    }
    if (!data) throw new Error(lastReason || 'inner pass failed after 3 attempts');
    attachInner(chatId, msgId, data);
  } catch {
    setMessage(chatId, msgId, (m) => (m.revealing ? { ...m, revealing: false } : m));
    scheduleSave(chatId, true);
  } finally {
    clearTimeout(timeout);
    if (innerAborts.get(msgId) === controller) innerAborts.delete(msgId);
  }
}

interface StreamOutput {
  result: { content: string; reasoning: string };
  stats: PromptStats;
  presetName: string;
  model: string;
}

async function runStream(
  chatId: string,
  history: HistoryTurn[],
  handlers: { onStart?: (stats: PromptStats) => void; onContent: (full: string) => void; onReasoning: (full: string) => void },
  extra: {
    extraSystem?: string;
    tailSystem?: string;
    summary?: { text: string };
    voice?: boolean;
    state?: { rpg?: string; tracker?: string };
  },
  signal: AbortSignal,
): Promise<StreamOutput> {
  const settings = useSettings.getState();
  const preset = getPreset(settings);
  const lib = useLibrary.getState();
  const chat = lib.chats.find((c) => c.id === chatId);
  const char = chat ? lib.cards.find((c) => c.id === chat.characterId) : undefined;
  if (!chat || !char) throw new Error('No active chat.');

  const built = buildPrompt({
    char,
    history,
    settings,
    preset,
    extraSystem: extra.extraSystem,
    tailSystem: extra.tailSystem,
    voice: extra.voice,
    summary: extra.summary,
    state: extra.state,
  });
  handlers.onStart?.(built.stats);

  let content = '';
  let reasoning = '';
  const result = await generateReply(settings, built.messages, {
    signal,
    onDelta: (d) => {
      content += d;
      handlers.onContent(content);
    },
    onReasoning: (d) => {
      reasoning += d;
      handlers.onReasoning(reasoning);
    },
  });
  return {
    result: { content: result.content || content, reasoning: result.reasoning || reasoning },
    stats: built.stats,
    presetName: preset.name,
    model: resolveTarget(settings).model || 'model',
  };
}

/** Fills in defaults for a character that came from outside (IndexedDB, server sync, backup file). */
function normalizeCard(c: Character): Character {
  const base = blankCharacter();
  return {
    ...base,
    ...c,
    id: c.id || base.id,
    lorebook: { ...emptyLorebook(), ...(c.lorebook ?? {}), entries: c.lorebook?.entries ?? [] },
    alternateGreetings: Array.isArray(c.alternateGreetings) ? c.alternateGreetings : [],
    tags: Array.isArray(c.tags) ? c.tags : [],
  };
}

/* ------------------------------------------------------------------ */
/* store                                                               */
/* ------------------------------------------------------------------ */

type GenMode = 'append' | 'regenerate' | 'continue';

interface LibraryStore {
  ready: boolean;
  loadError: string | null;
  cards: Character[];
  chats: Chat[];
  activeCharId: string | null;
  activeChatId: string | null;
  generating: boolean;
  /** True while the Summarize extension is writing a recap. */
  summarizing: boolean;
  /** True while Spark mode is waiting on a model reply (pauses server pulls so nothing is overwritten). */
  sparkBusy: boolean;

  load: () => Promise<void>;
  addCharacters: (chars: Character[]) => Promise<Character[]>;
  updateCard: (id: string, patch: Partial<Character>, opts?: { focusGreetingTexts?: string[] }) => Promise<void>;
  toggleFav: (id: string) => Promise<void>;
  deleteCard: (id: string) => Promise<void>;
  openCharacter: (charId: string) => void;
  newChat: (charId: string, greetingIndex?: number) => Chat | null;
  selectChat: (chatId: string) => void;
  renameChat: (chatId: string, title: string) => void;
  deleteChat: (chatId: string) => void;
  clearCharacterChats: (charId: string) => Promise<void>;
  clearAllChats: () => Promise<void>;

  send: (text: string) => Promise<void>;
  regenerate: (messageId: string) => Promise<void>;
  swipe: (messageId: string, dir: -1 | 1) => void;
  setSwipe: (messageId: string, index: number) => void;
  /** Release a reply held behind the inner-self loading animation ("Show now"). */
  revealNow: (messageId: string) => void;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
  deleteFrom: (messageId: string) => void;
  continueLast: () => Promise<void>;
  impersonate: () => Promise<void>;
  stop: () => void;

  /** Summarize extension: fold older messages into the active chat's recap. */
  summarizeNow: (opts?: { auto?: boolean }) => Promise<boolean>;
  clearSummary: () => void;

  /** RPG stats / Chat tracker: which kind is being refreshed by the model right now. */
  statsBusy: Record<StatsKind, boolean>;
  /** Manual values edit from the stats HUD. */
  setStatValue: (chatId: string, kind: StatsKind, fieldId: string, value: TrackValue) => void;
  /** Back to the field defaults for this chat. */
  resetStats: (chatId: string, kind: StatsKind) => void;
  /** "Update now": let the extension's model refresh the values from the latest messages. */
  updateStats: (chatId: string, kind: StatsKind) => Promise<boolean>;

  replaceAll: (cards: Character[], chats: Chat[]) => Promise<void>;
}

export const useLibrary = create<LibraryStore>()((set, get) => {
  /** Shared generation routine for append / regenerate / continue. */
  async function generateInto(
    chatId: string,
    targetId: string,
    mode: GenMode,
    history: HistoryTurn[],
    extra: {
      extraSystem?: string;
      tailSystem?: string;
      summary?: { text: string };
      voice?: boolean;
      state?: { rpg?: string; tracker?: string };
    } = {},
  ): Promise<void> {
    const chat = get().chats.find((c) => c.id === chatId);
    const target = chat?.messages.find((m) => m.id === targetId);
    if (!chat || !target) return;

    let prevSwipes: string[] | undefined;
    let prevInnerSwipes: (InnerSelfMessageData | null)[] | undefined;
    let prevThoughtsSwipes: (string | null)[] | undefined;
    let prevIndex = 0;
    let baseContent = '';
    // inner-self state as it stood before this message (a regenerate / swipe rolls back to this)
    const targetIdx = chat.messages.findIndex((m) => m.id === targetId);
    // Inner selves extension: decide now whether this reply gets the inner rewrite pass.
    const innerCfgStart = useSettings.getState().extensions.innerSelf;
    const innerCharStart = get().cards.find((c) => c.id === chat.characterId);
    const innerDefs = innerCfgStart?.enabled && innerCharStart ? effectiveInnerSelves(innerCharStart) : [];
    const innerWillRun = innerDefs.length > 0 && rollInnerAppearance(innerCfgStart);
    innerSkipped.delete(targetId);
    const innerPrior = stateBeforeMessage(chat.messages, targetIdx >= 0 ? targetIdx : chat.messages.length - 1);

    if (mode === 'regenerate') {
      prevSwipes = target.swipes && target.swipes.length > 0 ? [...target.swipes] : [target.content];
      prevIndex = target.swipes && target.swipes.length > 0 ? (target.swipeIndex ?? 0) : 0;
      prevInnerSwipes = innerArrayFor(target, prevSwipes.length);
      prevThoughtsSwipes = thoughtsArrayFor(target, prevSwipes.length);
      const newSwipes = [...prevSwipes, ''];
      const newInnerSwipes = [...prevInnerSwipes, null];
      const newThoughtsSwipes = [...prevThoughtsSwipes, null];
      setMessage(chatId, targetId, (m) => ({
        ...m,
        swipes: newSwipes,
        swipeIndex: newSwipes.length - 1,
        innerSwipes: newInnerSwipes,
        inner: undefined,
        thoughtsSwipes: newThoughtsSwipes,
        thoughts: undefined,
        revealing: false,
        content: '',
        pending: true,
        error: undefined,
        reasoning: undefined,
        meta: undefined,
      }));
    } else if (mode === 'continue') {
      baseContent = target.content;
      setMessage(chatId, targetId, (m) => ({ ...m, pending: true, error: undefined, reasoning: undefined }));
    } else {
      setMessage(chatId, targetId, (m) => ({ ...m, pending: true }));
    }
    scheduleSave(chatId, true);

    const controller = new AbortController();
    abortController = controller;
    set({ generating: true });

    const started = Date.now();
    let reasoning = '';
    let stats: PromptStats | undefined;
    let full = '';
    let flushedAt = 0;

    const writeContent = (content: string, extraPatch: Partial<ChatMessage> = {}) => {
      setMessage(chatId, targetId, (m) => {
        let next: ChatMessage = { ...m, content, ...extraPatch };
        if (mode === 'regenerate') {
          const swipes = [...(m.swipes ?? [''])];
          swipes[m.swipeIndex ?? swipes.length - 1] = content;
          next = { ...next, swipes };
        }
        return next;
      });
    };

    const flush = (force = false) => {
      const now = performance.now();
      if (!force && now - flushedAt < 45) return;
      flushedAt = now;
      // stream the text live as always; if the inner rewrite pass will run, the finished reply is held behind
      // the loader and then replaced by the rewritten one
      writeContent(baseContent + full, reasoning ? { reasoning } : {});
    };

    try {
      const out = await runStream(
        chatId,
        history,
        {
          onStart: (s) => {
            stats = s;
          },
          onContent: (text) => {
            full = text;
            flush();
          },
          onReasoning: (text) => {
            reasoning = text;
            flush();
          },
        },
        extra,
        controller.signal,
      );

      const rawFinal = baseContent + (out.result.content || full);
      // Formatting-fix extension (off by default): balances stray ** / * / " markers in the finished reply
      const fixCfg = useSettings.getState().extensions.formatting;
      const finalContent = fixCfg?.enabled ? fixFormatting(rawFinal, fixCfg).text : rawFinal;
      const finalReasoning = out.result.reasoning || reasoning;
      const durationMs = Date.now() - started;
      // Inner selves extension: the finished stage-1 reply is held behind a loading animation while the
      // inner pass rewrites it with inner selves woven in; "Show now" skips the rewrite and keeps this text.
      const settingsNow = useSettings.getState();
      writeContent(finalContent, {
        pending: false,
        error: undefined,
        reasoning: finalReasoning || undefined,
        ...(innerWillRun ? { revealing: true } : {}),
        meta: {
          model: out.model,
          preset: out.presetName,
          promptTokens: stats?.promptTokens,
          completionTokens: undefined,
          durationMs,
          lore: stats?.loreMatched.length ? stats.loreMatched : undefined,
        },
      });
      set((s) => ({
        chats: patchChat(s.chats, chatId, (c) => ({ ...c, updatedAt: Date.now() })),
      }));
      scheduleSave(chatId, true);
      // RPG stats / tracker extensions: refresh the chat's values from the reply that just finished
      void autoUpdateStats(chatId);
      if (innerWillRun && innerCharStart) {
        // Give the inner pass the same context as the main reply: the full history the main reply saw
        // (with the recap if one exists), not just a few recent messages — so the rewrite fits the story.
        const userNameNow = settingsNow.userName.trim() || 'Traveler';
        let historyText = history
          .map((h) => `${h.role === 'assistant' ? innerCharStart.name : userNameNow}: ${h.content}`)
          .join('\n\n');
        if (extra.summary?.text) historyText = `[Recap of earlier story]\n${extra.summary.text}\n\n${historyText}`;
        if (historyText.length > 16000) historyText = `…\n${historyText.slice(-16000)}`;
        // thoughts wait for the inner rewrite so they react to the final text; the campaign planner plans the next move
        void finalizeInner(chatId, targetId, chat.characterId, {
          prior: innerPrior,
          reply: finalContent,
          historyText,
        }).then(async () => {
          await writeThoughtsFor(chatId, targetId);
          void runSeductionPlanner(chatId);
        });
      } else {
        // Thoughts extension: silently write private thoughts for the finished reply
        void writeThoughtsFor(chatId, targetId);
        void runSeductionPlanner(chatId);
      }
    } catch (err) {
      const aborted = isAbortError(err);
      const partial = baseContent + full;

      if (mode === 'regenerate' && prevSwipes) {
        if (aborted && full.trim()) {
          // Keep the partial reply as the new swipe.
          writeContent(partial, { pending: false, reasoning: reasoning || undefined });
        } else {
          // Revert to the previous swipe; surface errors on the message.
          setMessage(chatId, targetId, (m) => ({
            ...m,
            swipes: prevSwipes,
            swipeIndex: prevIndex,
            innerSwipes: prevInnerSwipes,
            inner: prevInnerSwipes?.[prevIndex] ?? undefined,
            thoughtsSwipes: prevThoughtsSwipes,
            thoughts: prevThoughtsSwipes?.[prevIndex] ?? undefined,
            revealing: false,
            content: prevSwipes![prevIndex],
            pending: false,
            error: aborted ? undefined : errorMessage(err),
            reasoning: undefined,
          }));
        }
      } else if (mode === 'append' && aborted && !partial.trim()) {
        removeMessage(chatId, targetId);
      } else {
        setMessage(chatId, targetId, (m) => ({
          ...m,
          content: partial,
          pending: false,
          reasoning: reasoning || undefined,
          error: aborted ? undefined : errorMessage(err),
        }));
      }
      if (!aborted) useUi.getState().toast(errorMessage(err), 'error');
      scheduleSave(chatId, true);
    } finally {
      if (abortController === controller) abortController = null;
      set({ generating: false });
    }
  }

  return {
    ready: false,
    loadError: null,
    cards: [],
    chats: [],
    activeCharId: null,
    activeChatId: null,
    generating: false,
    summarizing: false,
    sparkBusy: false,
    statsBusy: { rpg: false, tracker: false },

    /* ---------------- loading & cards ---------------- */

    load: async () => {
      try {
        const [cardsRaw, chatsRaw] = await Promise.all([
          dbGetAll<Character>('cards'),
          dbGetAll<Chat>('chats'),
        ]);
        const cards: Character[] = cardsRaw.map(normalizeCard);
        const cardIds = new Set(cards.map((c) => c.id));
        const chats: Chat[] = chatsRaw
          .filter((c) => cardIds.has(c.characterId))
          .map((c) =>
            normalizeChatRecaps({
              ...c,
              messages: (c.messages ?? []).map((m) => ({ ...m, pending: false })),
            }),
          );
        const mostRecent = [...chats].sort((a, b) => b.updatedAt - a.updatedAt)[0];
        set({
          ready: true,
          loadError: null,
          cards,
          chats,
          activeCharId: mostRecent?.characterId ?? null,
          activeChatId: mostRecent?.id ?? null,
        });
      } catch (err) {
        const msg = `Could not open local storage: ${errorMessage(err)}`;
        set({ ready: true, loadError: msg });
        useUi.getState().toast(msg, 'error');
      }
    },

    addCharacters: async (chars) => {
      const now = Date.now();
      const prepared = chars.map((c) => ({ ...c, id: c.id || uid('char'), createdAt: c.createdAt || now, updatedAt: now }));
      for (const c of prepared) {
        try {
          await dbPut('cards', c);
        } catch (err) {
          console.error('Failed to store card', err);
        }
      }
      set((s) => ({ cards: [...prepared, ...s.cards] }));
      return prepared;
    },

    updateCard: async (id, patch, opts) => {
      let updated: Character | null = null;
      set((s) => ({
        cards: s.cards.map((c) => {
          if (c.id !== id) return c;
          updated = { ...c, ...patch, updatedAt: Date.now() };
          return updated;
        }),
      }));
      if (updated) {
        try {
          await dbPut('cards', updated);
        } catch (err) {
          useUi.getState().toast(`Could not save character: ${errorMessage(err)}`, 'error');
        }
        // edited openings must reach the chats that already exist: rebuild every greeting message of
        // this character from the card (otherwise the swipe list / openings stay stale until a new chat)
        if ('firstMes' in patch || 'alternateGreetings' in patch) {
          const card = updated;
          let touched = false;
          const chats = get().chats.map((chat) => {
            if (chat.characterId !== id) return chat;
            const next = syncChatGreetings(chat, card, { focusTexts: opts?.focusGreetingTexts });
            if (!next) return chat;
            touched = true;
            scheduleSave(chat.id, true);
            return next;
          });
          if (touched) set({ chats });
        }
      }
    },

    toggleFav: async (id) => {
      const card = get().cards.find((c) => c.id === id);
      if (card) await get().updateCard(id, { fav: !card.fav });
    },

    deleteCard: async (id) => {
      const s = get();
      const chatIds = s.chats.filter((c) => c.characterId === id).map((c) => c.id);
      for (const cid of chatIds) {
        const t = saveTimers.get(cid);
        if (t) clearTimeout(t);
        saveTimers.delete(cid);
      }
      try {
        await dbDelete('cards', id);
        await dbDeleteMany('chats', chatIds);
      } catch (err) {
        useUi.getState().toast(`Could not delete: ${errorMessage(err)}`, 'error');
      }
      const remainingCards = s.cards.filter((c) => c.id !== id);
      const remainingChats = s.chats.filter((c) => c.characterId !== id);
      let activeChatId = s.activeChatId;
      let activeCharId = s.activeCharId;
      if (s.activeCharId === id) {
        const nextChar = remainingCards[0] ?? null;
        activeCharId = nextChar?.id ?? null;
        const nextChat = nextChar
          ? [...remainingChats].filter((c) => c.characterId === nextChar.id).sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null
          : null;
        activeChatId = nextChat?.id ?? null;
      }
      set({ cards: remainingCards, chats: remainingChats, activeCharId, activeChatId });
    },

    /* ---------------- chats ---------------- */

    openCharacter: (charId) => {
      const s = get();
      if (s.generating) get().stop();
      const char = s.cards.find((c) => c.id === charId);
      if (!char) return;
      const latest = s.chats
        .filter((c) => c.characterId === charId && c.mode !== 'spark')
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (latest) {
        set({ activeCharId: charId, activeChatId: latest.id });
      } else {
        get().newChat(charId);
      }
    },

    newChat: (charId, greetingIndex = 0) => {
      const s = get();
      if (s.generating) get().stop();
      const char = s.cards.find((c) => c.id === charId);
      if (!char) return null;
      const chat = createChat(char, greetingIndex);
      set({ chats: [chat, ...s.chats], activeCharId: charId, activeChatId: chat.id });
      scheduleSave(chat.id, true);
      return chat;
    },

    selectChat: (chatId) => {
      const chat = get().chats.find((c) => c.id === chatId);
      if (!chat) return;
      if (get().generating) get().stop();
      set({ activeChatId: chatId, activeCharId: chat.characterId });
    },

    renameChat: (chatId, title) => {
      const clean = title.trim() || 'New chat';
      set((s) => ({ chats: patchChat(s.chats, chatId, (c) => ({ ...c, title: clean })) }));
      scheduleSave(chatId, true);
    },

    deleteChat: (chatId) => {
      const s = get();
      const chat = s.chats.find((c) => c.id === chatId);
      if (!chat) return;
      if (s.activeChatId === chatId && s.generating) get().stop();
      const t = saveTimers.get(chatId);
      if (t) clearTimeout(t);
      saveTimers.delete(chatId);
      void dbDelete('chats', chatId).catch((err) => useUi.getState().toast(`Could not delete chat: ${errorMessage(err)}`, 'error'));
      const remaining = s.chats.filter((c) => c.id !== chatId);
      if (s.activeChatId !== chatId) {
        set({ chats: remaining });
        return;
      }
      const next = remaining
        .filter((c) => c.characterId === chat.characterId && c.mode !== 'spark')
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (next) {
        set({ chats: remaining, activeChatId: next.id, activeCharId: next.characterId });
      } else {
        set({ chats: remaining, activeChatId: null });
        get().newChat(chat.characterId);
      }
    },

    clearCharacterChats: async (charId) => {
      const s = get();
      const ids = s.chats.filter((c) => c.characterId === charId).map((c) => c.id);
      if (get().generating && ids.includes(get().activeChatId ?? '')) get().stop();
      for (const id of ids) {
        const t = saveTimers.get(id);
        if (t) clearTimeout(t);
        saveTimers.delete(id);
      }
      try {
        await dbDeleteMany('chats', ids);
      } catch (err) {
        useUi.getState().toast(`Could not clear chats: ${errorMessage(err)}`, 'error');
      }
      set((st) => ({ chats: st.chats.filter((c) => c.characterId !== charId), activeChatId: null }));
      get().newChat(charId);
    },

    clearAllChats: async () => {
      if (get().generating) get().stop();
      for (const t of saveTimers.values()) clearTimeout(t);
      saveTimers.clear();
      try {
        await dbClear('chats');
      } catch (err) {
        useUi.getState().toast(`Could not clear chats: ${errorMessage(err)}`, 'error');
      }
      set({ chats: [], activeChatId: null });
    },

    /* ---------------- messaging ---------------- */

    send: async (text) => {
      const trimmed = text.trim();
      const s = get();
      if (!trimmed || s.generating) return;
      const chat = s.chats.find((c) => c.id === s.activeChatId);
      const char = chat ? s.cards.find((c) => c.id === chat.characterId) : undefined;
      if (!chat || !char) return;

      const now = Date.now();
      const userMsg: ChatMessage = { id: uid('msg'), role: 'user', content: trimmed, createdAt: now };
      const placeholder: ChatMessage = { id: uid('msg'), role: 'assistant', content: '', createdAt: now + 1, pending: true };
      const title = chat.title && chat.title !== 'New chat' ? chat.title : truncate(trimmed, 46);

      set((st) => ({
        chats: patchChat(st.chats, chat.id, (c) => ({
          ...c,
          title,
          updatedAt: now,
          messages: [...c.messages, userMsg, placeholder],
        })),
      }));
      scheduleSave(chat.id, true);

      await autoSummarize(chat.id);
      const fresh = get().chats.find((c) => c.id === chat.id) ?? chat;
      const ctx = promptContext(fresh, fresh.messages);
      await generateInto(chat.id, placeholder.id, 'append', ctx.history, { summary: ctx.summary, state: ctx.state });
    },

    regenerate: async (messageId) => {
      const s = get();
      if (s.generating) return;
      const chat = s.chats.find((c) => c.id === s.activeChatId);
      if (!chat) return;
      const idx = chat.messages.findIndex((m) => m.id === messageId);
      if (idx < 0) return;
      const target = chat.messages[idx];
      if (target.role !== 'assistant') return;
      await autoSummarize(chat.id);
      const fresh = get().chats.find((c) => c.id === chat.id) ?? chat;
      const cutAt = fresh.messages.findIndex((m) => m.id === messageId);
      const ctx = promptContext(fresh, cutAt >= 0 ? fresh.messages.slice(0, cutAt) : []);
      await generateInto(chat.id, messageId, 'regenerate', ctx.history, { summary: ctx.summary, state: ctx.state });
    },

    swipe: (messageId, dir) => {
      const s = get();
      const chat = s.chats.find((c) => c.id === s.activeChatId);
      if (!chat || s.generating) return;
      const idx = chat.messages.findIndex((m) => m.id === messageId);
      const msg = chat.messages[idx];
      if (!msg || msg.role !== 'assistant' || msg.pending) return;
      const count = msg.swipes?.length ?? 0;
      const cur = msg.swipeIndex ?? 0;

      // SillyTavern behaviour: swiping right past the newest swipe on the newest reply asks the
      // model for a fresh one (a new swipe) — only ever for the character's reply. Greetings are
      // excluded: swiping an opening at the end loops back to the first one instead (use the
      // "New opening" button on the greeting to ask for an extra opening).
      if (dir === 1 && cur >= count - 1 && msg.greeting !== true && idx !== 0) {
        const newestAssistant = chat.messages.slice(idx + 1).every((m) => m.role !== 'assistant');
        if (newestAssistant) {
          void get().regenerate(messageId);
          return;
        }
      }
      if (count < 2) return;
      const next = (((cur + dir) % count) + count) % count;
      get().setSwipe(messageId, next);
    },

    setSwipe: (messageId, index) => {
      const chatId = get().activeChatId;
      if (!chatId) return;
      setMessage(chatId, messageId, (m) => {
        if (!m.swipes || m.swipes.length === 0) return m;
        const i = Math.max(0, Math.min(m.swipes.length - 1, index));
        // inner selves and thoughts belong to the swipe: switch to that swipe's snapshot (or none for an unswiped reply)
        const inner = m.innerSwipes ? (m.innerSwipes[i] ?? undefined) : m.inner;
        const thoughts = m.thoughtsSwipes ? (m.thoughtsSwipes[i] ?? undefined) : m.thoughts;
        return { ...m, swipeIndex: i, content: m.swipes[i], inner, thoughts, revealing: false };
      });
      const c = get().chats.find((x) => x.id === chatId);
      if (c) {
        const next = markRecapStale(c, c.messages.findIndex((m) => m.id === messageId));
        if (next !== c) set((st) => ({ chats: patchChat(st.chats, chatId, () => next) }));
      }
      scheduleSave(chatId, true);
    },

    /** "Show now": skip the inner rewrite — reveal the stage-1 reply and cancel the inner pass. */
    revealNow: (messageId) => {
      const chatId = get().activeChatId;
      if (!chatId) return;
      innerAborts.get(messageId)?.abort();
      innerAborts.delete(messageId);
      innerSkipped.add(messageId);
      setMessage(chatId, messageId, (m) => (m.revealing ? { ...m, revealing: false } : m));
      scheduleSave(chatId, true);
    },

    editMessage: (messageId, content) => {
      const chatId = get().activeChatId;
      if (!chatId) return;
      setMessage(chatId, messageId, (m) => {
        if (m.swipes && m.swipes.length > 0) {
          const swipes = [...m.swipes];
          swipes[m.swipeIndex ?? 0] = content;
          return { ...m, content, swipes };
        }
        return { ...m, content };
      });
      const c = get().chats.find((x) => x.id === chatId);
      if (c) {
        const next = markRecapStale(c, c.messages.findIndex((m) => m.id === messageId));
        if (next !== c) set((st) => ({ chats: patchChat(st.chats, chatId, () => next) }));
      }
      scheduleSave(chatId, true);
    },

    deleteMessage: (messageId) => {
      const chatId = get().activeChatId;
      if (!chatId) return;
      const before = get().chats.find((x) => x.id === chatId);
      const idx = before ? before.messages.findIndex((m) => m.id === messageId) : -1;
      removeMessage(chatId, messageId);
      if (before) {
        const next = markRecapStale(before, idx);
        if (next !== before) set((st) => ({ chats: patchChat(st.chats, chatId, (c) => ({ ...c, recaps: next.recaps })) }));
      }
      scheduleSave(chatId, true);
    },

    deleteFrom: (messageId) => {
      const chatId = get().activeChatId;
      if (!chatId) return;
      set((s) => ({
        chats: patchChat(s.chats, chatId, (c) => {
          const idx = c.messages.findIndex((m) => m.id === messageId);
          if (idx < 0) return c;
          const trimmed = { ...c, messages: c.messages.slice(0, idx) };
          return markRecapStale(trimmed, idx);
        }),
      }));
      scheduleSave(chatId, true);
    },

    continueLast: async () => {
      const s = get();
      if (s.generating) return;
      const chat = s.chats.find((c) => c.id === s.activeChatId);
      if (!chat) return;
      const last = [...chat.messages].reverse().find((m) => !m.hidden);
      if (!last || last.role !== 'assistant') {
        useUi.getState().toast('There is no character reply to continue yet.', 'info');
        return;
      }
      if (last.error && !last.content.trim()) {
        await get().regenerate(last.id);
        return;
      }
      await autoSummarize(chat.id);
      const fresh = get().chats.find((c) => c.id === chat.id) ?? chat;
      const ctx = promptContext(fresh, fresh.messages);
      await generateInto(chat.id, last.id, 'continue', ctx.history, {
        summary: ctx.summary,
        state: ctx.state,
        tailSystem:
          "[Continue {{char}}'s last message exactly where it stops. Do not repeat any words already written, do not recap, and do not start a new paragraph unless the sentence needs it. Keep the same tense, voice and style.]",
      });
    },

    impersonate: async () => {
      const s = get();
      if (s.generating) return;
      const chat = s.chats.find((c) => c.id === s.activeChatId);
      if (!chat) return;
      await autoSummarize(chat.id);
      const fresh = get().chats.find((c) => c.id === chat.id) ?? chat;
      const ctx = promptContext(fresh, fresh.messages);
      if (ctx.history.length === 0 && !ctx.summary) {
        useUi.getState().toast('Start the story with your own message first.', 'info');
        return;
      }
      const controller = new AbortController();
      abortController = controller;
      set({ generating: true });
      useUi.getState().setDraft('');
      try {
        const out = await runStream(
          chat.id,
          ctx.history,
          {
            onContent: (full) => useUi.getState().setDraft(full.trimStart()),
            onReasoning: () => {},
          },
          {
            summary: ctx.summary,
            state: ctx.state,
            voice: false,
            tailSystem:
              "[Write {{user}}'s next message only, in first person: their words and actions, in one to three short paragraphs at most. Do not write {{char}}'s reply or reaction. Do not prefix the message with \"{{user}}:\".]",
          },
          controller.signal,
        );
        useUi.getState().setDraft(out.result.content.trim());
      } catch (err) {
        if (!isAbortError(err)) useUi.getState().toast(errorMessage(err), 'error');
      } finally {
        if (abortController === controller) abortController = null;
        set({ generating: false });
      }
    },

    stop: () => {
      abortController?.abort();
    },

    /* ---------------- summarize extension ---------------- */

    /* ---------------- RPG stats / chat tracker ---------------- */

    setStatValue: (chatId, kind, fieldId, value) => {
      set((st) => ({
        chats: patchChat(st.chats, chatId, (c) => {
          const prev = c[kind] ?? {};
          const next = { ...prev, [fieldId]: value };
          return kind === 'rpg' ? { ...c, rpg: next } : { ...c, tracker: next };
        }),
      }));
      scheduleSave(chatId, true);
    },

    resetStats: (chatId, kind) => {
      set((st) => ({
        chats: patchChat(st.chats, chatId, (c) => {
          if (kind === 'rpg') {
            const { rpg: _r, rpgUpdatedAt: _ru, ...rest } = c;
            return rest;
          }
          const { tracker: _t, trackerUpdatedAt: _tu, ...rest } = c;
          return rest;
        }),
      }));
      scheduleSave(chatId, true);
    },

    updateStats: (chatId, kind) => refreshStats(chatId, kind),

    summarizeNow: async (opts = {}) => {
      const s = get();
      const chat = s.chats.find((c) => c.id === s.activeChatId);
      const char = chat ? s.cards.find((c) => c.id === chat.characterId) : undefined;
      if (!chat || !char) {
        if (!opts.auto) useUi.getState().toast('Open a chat first — the recap belongs to the story you are reading.', 'info');
        return false;
      }
      if (s.summarizing || s.generating) return false;
      const settings = useSettings.getState();
      const cfg = clampSummarize(settings.extensions.summarize);
      const plan = planRecapGroups(chat, cfg);
      if (plan.groups.length === 0) {
        if (!opts.auto) {
          const eligibleCount = chat.messages.filter(recapEligible).length;
          const oldCount = Math.max(0, plan.uncovered - plan.keep.length);
          const need = oldCount > 0 ? Math.max(0, cfg.groupSize - (oldCount % cfg.groupSize)) : cfg.groupSize;
          useUi.getState().toast(
            oldCount > 0
              ? `Not enough old messages for a full group yet — ${oldCount} older message${oldCount === 1 ? '' : 's'} waiting; ${need} more to fill the next group of ${cfg.groupSize} (the newest ${plan.keep.length} always stay verbatim).`
              : plan.coveredSoFar > 0
                ? `Nothing new to summarize — the recaps already cover ${plan.coveredSoFar} message${plan.coveredSoFar === 1 ? '' : 's'} and the newest ${plan.uncovered} stay verbatim (a group needs ${cfg.groupSize} older messages).`
                : `Not enough messages yet — messages older than the newest ${cfg.keepRecent} are summarized in groups of ${cfg.groupSize} (this chat has ${eligibleCount}).`,
            'info',
          );
        }
        return false;
      }

      const reportRecapError = (err: unknown) => {
        const raw = errorMessage(err);
        const target = resolveTarget(settings, settings.taskRoutes?.summarize);
        const thinkingSnag = /ran out of reply tokens|thinking but no reply text|empty response|empty recap/i.test(raw);
        useUi
          .getState()
          .toast(
            thinkingSnag
              ? `Could not write the recap: the recap model (${target.connectionName} · ${target.model || 'no model'}) spent its reply budget thinking and wrote no text. Pick a non-thinking, cheap model for recaps — Settings → Extensions → Story recap → Settings → Model for recaps.`
              : `Could not write the recap: ${raw}`,
            'error',
          );
      };

      // One numbered recap per complete group of `groupSize` messages (oldest group first); earlier
      // recaps feed each later group as context only. Groups already written are kept if a later one fails.
      const base = plan.rebuild ? [] : plan.previousRecaps;
      const added: ChatRecap[] = [];
      let lastErr: unknown = null;
      set({ summarizing: true, generating: true });
      try {
        for (const group of plan.groups) {
          try {
            const text = await summarizeMessages(settings, {
              charName: char.name,
              userName: settings.userName.trim() || 'Traveler',
              messages: group,
              previous: base.length + added.length ? recapsPromptText([...base, ...added]) : undefined,
              recapCount: base.length + added.length,
              cfg,
            });
            const anchorId = group[group.length - 1].id;
            const now = get().chats.find((c) => c.id === chat.id);
            if (!now || !now.messages.some((m) => m.id === anchorId)) {
              lastErr = new Error('The chat changed while recapping.');
              break;
            }
            added.push({ id: uid('recap'), text, lastId: anchorId, covered: group.length, createdAt: Date.now() });
            // persist after each group so a later failure keeps the groups already summarized
            set((st) => ({
              chats: patchChat(st.chats, chat.id, (c) => ({ ...c, recaps: [...base, ...added] })),
            }));
            scheduleSave(chat.id, true);
          } catch (e) {
            lastErr = e;
            break;
          }
        }
        if (added.length === 0) throw lastErr ?? new Error('No recap was written.');
        autoSummarizeBlocked.delete(chat.id);
        const newCount = added.reduce((n, r) => n + r.covered, 0);
        const recaps = [...base, ...added];
        const total = plan.coveredSoFar + newCount;
        useUi.getState().toast(
          added.length === 1
            ? `Recap #${recaps.length} added — covers ${newCount} new message${newCount === 1 ? '' : 's'} (recaps cover ${total} message${total === 1 ? '' : 's'} in ${recaps.length} part${recaps.length === 1 ? '' : 's'}).`
            : `${added.length} recaps added (#${base.length + 1}–#${recaps.length}) — cover ${newCount} new messages in groups of ${cfg.groupSize} (recaps cover ${total} messages in ${recaps.length} parts).`,
          lastErr ? 'info' : 'ok',
        );
        if (lastErr && !opts.auto) reportRecapError(lastErr);
        return true;
      } catch (err) {
        if (!isAbortError(err)) {
          if (opts.auto) {
            // automatic recap failures stay silent and pause auto-recaps for a while — the chat reply itself
            // is unaffected, so an error toast on every turn would look like a stuck error state
            autoSummarizeBlocked.set(chat.id, Date.now() + 5 * 60_000);
          } else {
            reportRecapError(err);
          }
        }
        return false;
      } finally {
        set({ summarizing: false, generating: false });
      }
    },

    clearSummary: () => {
      const chatId = get().activeChatId;
      if (!chatId) return;
      set((st) => ({ chats: patchChat(st.chats, chatId, (c) => ({ ...c, recaps: undefined })) }));
      scheduleSave(chatId, true);
    },

    replaceAll: async (cardsIn, chatsIn) => {
      if (get().generating) get().stop();
      for (const t of saveTimers.values()) clearTimeout(t);
      saveTimers.clear();
      // fill in defaults for cards/chats that came from outside (server sync, backup files)
      const cards = cardsIn.map(normalizeCard);
      const chats: Chat[] = chatsIn.map((c) =>
        normalizeChatRecaps({
          ...c,
          messages: (c.messages ?? []).map((m) => ({ ...m, pending: false })),
        }),
      );
      try {
        await dbClear('cards');
        await dbClear('chats');
        for (const c of cards) await dbPut('cards', c);
        for (const c of chats) await dbPut('chats', c);
      } catch (err) {
        useUi.getState().toast(`Backup restore failed: ${errorMessage(err)}`, 'error');
      }
      const mostRecent = [...chats].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      set({
        cards,
        chats,
        activeCharId: mostRecent?.characterId ?? null,
        activeChatId: mostRecent?.id ?? null,
      });
    },
  };
});
