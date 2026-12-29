import { create } from 'zustand';
import type { Chat, DatingProfile, SparkBubble, SparkStatus } from '../types';
import { dbDelete, dbPut } from '../lib/db';
import {
  DEFAULT_SPARK,
  bubbleToMessage,
  deriveProfile,
  fallbackFollowUp,
  fallbackOpener,
  fallbackStatusUpdate,
  gapText,
  generateSpark,
  generateSparkProfile,
  generateSparkStatus,
  makeSparkChat,
  normalizeDatingProfile,
  personaFromSettings,
  seedSparkStatus,
  sparkChatForChar,
  sparkHash,
  sparkTranscript,
} from '../lib/spark';
import { errorMessage, isAbortError } from '../lib/util';
import { useLibrary } from './library';
import { useSettings } from './settings';
import { useUi } from './ui';

const controllers = new Map<string, AbortController>();
const active = new Set<string>();
const lastFailAt = new Map<string, number>();
const statusRunning = new Set<string>();
const profileJobs = new Map<string, Promise<void>>();

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

function putChat(chat: Chat, opts: { touch?: boolean; persist?: boolean } = {}): void {
  const next = opts.touch === false ? chat : { ...chat, updatedAt: Date.now() };
  const chats = useLibrary.getState().chats;
  const list = chats.some((c) => c.id === chat.id) ? chats.map((c) => (c.id === chat.id ? next : c)) : [next, ...chats];
  useLibrary.setState({ chats: list });
  if (opts.persist !== false) void dbPut('chats', next).catch(() => undefined);
}

function currentChat(chatId: string): Chat | undefined {
  return useLibrary.getState().chats.find((c) => c.id === chatId && c.mode === 'spark');
}

interface SparkStore {
  open: boolean;
  tab: 'discover' | 'chats' | 'profile';
  activeChatId: string | null;
  typing: Record<string, boolean>;
  busy: Record<string, boolean>;
  /** Last created match (shows the match celebration overlay until dismissed). */
  match: { charId: string; chatId: string } | null;
  /** Character id whose dating-profile sheet is open. */
  profileOf: string | null;
  profileEdit: boolean;

  setOpen: (open: boolean) => void;
  /** Fully closes Spark: stops work, closes sheets/chats and resets to the Discover tab. */
  closeAll: () => void;
  setTab: (tab: 'discover' | 'chats' | 'profile') => void;
  openChat: (chatId: string) => void;
  closeChat: () => void;
  dismissMatch: () => void;
  openProfile: (charId: string, edit?: boolean) => void;
  closeProfile: () => void;
  swipe: (charId: string, dir: 'pass' | 'like') => void;
  ensureOpener: (chatId: string) => Promise<void>;
  send: (chatId: string, bubbles: SparkBubble[]) => Promise<void>;
  followUp: (chatId: string) => Promise<void>;
  /** Updates the hidden match status (interest / trust / mood / red flags / secret notes). */
  updateStatus: (chatId: string, opts?: { manual?: boolean }) => Promise<void>;
  markSeen: (chatId: string) => void;
  unmatch: (chatId: string) => void;
  resetDeck: () => void;
  proactiveTick: () => void;
  updateProfile: (charId: string, patch: Partial<DatingProfile>) => Promise<void>;
  /** Auto-writes a full AI dating profile (public + hidden facts) for a card the first time it is matched. */
  ensureProfile: (charId: string) => Promise<void>;
  stopAll: () => void;
}

export const useSpark = create<SparkStore>()((set, get) => {
  function begin(chatId: string): AbortController {
    controllers.get(chatId)?.abort();
    const ctrl = new AbortController();
    controllers.set(chatId, ctrl);
    active.add(chatId);
    useLibrary.setState({ sparkBusy: true });
    set((s) => ({ busy: { ...s.busy, [chatId]: true }, typing: { ...s.typing, [chatId]: true } }));
    return ctrl;
  }

  function end(chatId: string, ctrl: AbortController): void {
    if (controllers.get(chatId) === ctrl) {
      controllers.delete(chatId);
      active.delete(chatId);
    }
    const stillActive = controllers.has(chatId);
    set((s) => ({
      busy: { ...s.busy, [chatId]: stillActive },
      typing: { ...s.typing, [chatId]: stillActive },
    }));
    useLibrary.setState({ sparkBusy: active.size > 0 || statusRunning.size > 0 });
  }

  /** Queues a hidden-status refresh after a delivered reply (respects the statusEnabled setting). */
  function scheduleStatus(chatId: string, ctrl: AbortController): void {
    if (ctrl.signal.aborted) return;
    void get().updateStatus(chatId);
  }

  const setTyping = (chatId: string, on: boolean) => set((s) => ({ typing: { ...s.typing, [chatId]: on } }));

  /** Shows the typing dots, appends the bubbles one by one, then stops. */
  async function deliver(chatId: string, bubbles: SparkBubble[], signal: AbortSignal): Promise<void> {
    for (let i = 0; i < bubbles.length; i++) {
      if (signal.aborted) break;
      if (i > 0) {
        setTyping(chatId, true);
        await sleep(450 + Math.random() * 550, signal);
      }
      const chat = currentChat(chatId);
      if (!chat) break;
      const msg = bubbleToMessage(bubbles[i], 'assistant', Date.now());
      putChat({ ...chat, messages: [...chat.messages, msg] });
      setTyping(chatId, false);
    }
  }

  function contextFor(chat: Chat) {
    const char = useLibrary.getState().cards.find((c) => c.id === chat.characterId);
    const settings = useSettings.getState();
    if (!char) return null;
    const profile = deriveProfile(char);
    return { char, settings, profile, skin: profile.skin ?? 'spark', persona: personaFromSettings(settings) };
  }

  return {
    open: false,
    tab: 'discover',
    activeChatId: null,
    typing: {},
    busy: {},
    match: null,
    profileOf: null,
    profileEdit: false,

    setOpen: (open) => set({ open }),
    closeAll: () => {
      get().stopAll();
      set({ open: false, tab: 'discover', activeChatId: null, match: null, profileOf: null, profileEdit: false });
    },
    setTab: (tab) => set({ tab, activeChatId: null }),
    closeChat: () => set({ activeChatId: null }),
    dismissMatch: () => set({ match: null }),
    openProfile: (charId, edit = false) => set({ profileOf: charId, profileEdit: edit }),
    closeProfile: () => set({ profileOf: null, profileEdit: false }),

    openChat: (chatId) => {
      set({ activeChatId: chatId, tab: 'chats', match: null });
      const chat = currentChat(chatId);
      if (!chat) return;
      // opening a chat counts as reading it — pins seenAt ahead of the opener we may generate next
      const last = chat.messages[chat.messages.length - 1];
      const sparkState = chat.spark ?? { matchedAt: chat.createdAt, follows: 0 };
      putChat({ ...chat, spark: { ...sparkState, seenAt: Math.max(sparkState.seenAt ?? 0, last?.createdAt ?? 0, Date.now()) } }, { touch: false });
      if (chat.messages.length === 0 && !get().busy[chatId]) void get().ensureOpener(chatId);
    },

    swipe: (charId, dir) => {
      const char = useLibrary.getState().cards.find((c) => c.id === charId);
      if (!char) return;
      const st = useSettings.getState();
      const cfg = st.spark ?? DEFAULT_SPARK;
      if (cfg.swiped?.[charId]) return;
      st.update({ spark: { ...cfg, swiped: { ...cfg.swiped, [charId]: dir === 'like' ? 'l' : 'p' } } });
      if (dir !== 'like') return;
      let chat = sparkChatForChar(useLibrary.getState().chats, charId);
      if (!chat) {
        chat = makeSparkChat(char);
        putChat(chat);
      }
      set({ match: { charId, chatId: chat.id } });
      // kick off the full AI dating profile right away — it is ready by the time they open the chat
      void get().ensureProfile(charId);
    },

    ensureOpener: async (chatId) => {
      if (get().busy[chatId]) return;
      const chat = currentChat(chatId);
      if (!chat || chat.messages.length > 0) return;
      const ctrl = begin(chatId);
      let fallbackCtx: ReturnType<typeof contextFor> = contextFor(chat);
      try {
        // first contact: format the whole card into a full dating profile (public fields + hidden facts)
        await get().ensureProfile(chat.characterId);
        const fresh = currentChat(chatId);
        if (!fresh) return;
        const ctx = contextFor(fresh);
        if (!ctx) return;
        fallbackCtx = ctx;
        const bubbles = await generateSpark(
          ctx.settings,
          { char: ctx.char, profile: ctx.profile, persona: ctx.persona, skin: ctx.skin, mode: 'opener', chat: fresh },
          ctrl.signal,
        );
        await deliver(chatId, bubbles.slice(0, 2), ctrl.signal);
      } catch (err) {
        if (!isAbortError(err) && !ctrl.signal.aborted && fallbackCtx) {
          // model failed — a fresh match still deserves a hello
          try {
            await deliver(chatId, fallbackOpener(fallbackCtx.profile, fallbackCtx.char.name, sparkHash(fallbackCtx.char.id)), ctrl.signal);
          } catch {
            /* aborted or unmounted */
          }
        }
      } finally {
        end(chatId, ctrl);
        scheduleStatus(chatId, ctrl);
      }
    },

    send: async (chatId, bubbles) => {
      const chat = currentChat(chatId);
      if (!chat || bubbles.length === 0) return;
      const now = Date.now();
      const userMsgs = bubbles.slice(0, 6).map((b, i) => bubbleToMessage(b, 'user', now + i));
      const sparkState = chat.spark ?? { matchedAt: chat.createdAt, follows: 0 };
      const nextChat: Chat = {
        ...chat,
        updatedAt: now,
        messages: [...chat.messages, ...userMsgs],
        spark: { ...sparkState, follows: 0, seenAt: now },
      };
      putChat(nextChat);
      lastFailAt.delete(chatId);
      const ctx = contextFor(nextChat);
      if (!ctx) return;
      const ctrl = begin(chatId);
      try {
        const reply = await generateSpark(
          ctx.settings,
          { char: ctx.char, profile: ctx.profile, persona: ctx.persona, skin: ctx.skin, mode: 'chat', chat: nextChat },
          ctrl.signal,
        );
        await deliver(chatId, reply.slice(0, 4), ctrl.signal);
      } catch (err) {
        if (!isAbortError(err) && !ctrl.signal.aborted) {
          useUi.getState().toast(`Spark: ${errorMessage(err)}`, 'error');
        }
      } finally {
        end(chatId, ctrl);
        scheduleStatus(chatId, ctrl);
      }
    },

    followUp: async (chatId) => {
      if (get().busy[chatId]) return;
      const chat = currentChat(chatId);
      if (!chat || chat.messages.length === 0) return;
      const last = chat.messages[chat.messages.length - 1];
      if (last.role !== 'assistant') return;
      const cfg = useSettings.getState().spark ?? DEFAULT_SPARK;
      const follows = chat.spark?.follows ?? 0;
      if (follows >= cfg.maxFollows) return;
      const ctx = contextFor(chat);
      if (!ctx) return;
      const followNumber = follows + 1;
      const gap = gapText(Date.now() - last.createdAt);
      const ctrl = begin(chatId);
      try {
        const bubbles = await generateSpark(
          ctx.settings,
          {
            char: ctx.char,
            profile: ctx.profile,
            persona: ctx.persona,
            skin: ctx.skin,
            mode: 'followup',
            chat,
            followNumber,
            maxFollows: cfg.maxFollows,
            gap,
          },
          ctrl.signal,
        );
        const cur = currentChat(chatId);
        if (cur) {
          const sp = cur.spark ?? { matchedAt: cur.createdAt, follows: 0 };
          putChat(
            {
              ...cur,
              spark: { ...sp, follows: followNumber, followTimes: [...(sp.followTimes ?? []), Date.now()].slice(-10) },
            },
            { touch: false },
          );
        }
        await deliver(chatId, bubbles.slice(0, 2), ctrl.signal);
      } catch (err) {
        if (!isAbortError(err) && !ctrl.signal.aborted) {
          lastFailAt.set(chatId, Date.now());
          // last-resort canned nudge so the chat stays alive even without a model
          try {
            const cur = currentChat(chatId);
            if (cur && (cur.spark?.follows ?? 0) < cfg.maxFollows) {
              putChat(
                {
                  ...cur,
                  spark: {
                    ...(cur.spark ?? { matchedAt: cur.createdAt, follows: 0 }),
                    follows: followNumber,
                    followTimes: [...(cur.spark?.followTimes ?? []), Date.now()].slice(-10),
                  },
                },
                { touch: false },
              );
              await deliver(chatId, fallbackFollowUp(followNumber), ctrl.signal);
            }
          } catch {
            /* aborted */
          }
        }
      } finally {
        end(chatId, ctrl);
        scheduleStatus(chatId, ctrl);
      }
    },

    updateStatus: async (chatId, opts) => {
      const chat = currentChat(chatId);
      if (!chat || chat.messages.length === 0) return;
      const cfg = useSettings.getState().spark ?? DEFAULT_SPARK;
      if (!cfg.statusEnabled && !opts?.manual) return;
      if (statusRunning.has(chatId)) return;
      const ctx = contextFor(chat);
      if (!ctx) return;
      const prev: SparkStatus =
        chat.spark?.status ?? seedSparkStatus(chat.characterId, ctx.profile, ctx.persona, chat.messages.length);
      statusRunning.add(chatId);
      useLibrary.setState({ sparkBusy: true });
      try {
        const input = {
          charName: ctx.char.name,
          userName: ctx.persona.name,
          status: prev,
          transcript: sparkTranscript(chat.messages, ctx.char.name, ctx.persona.name, 16),
          profileLine: `${ctx.char.name}: ${ctx.profile.tagline || '—'}; into ${ctx.profile.interests.slice(0, 4).join(', ') || '—'}. ${ctx.persona.name}: ${ctx.persona.bio || '—'}`,
          statusPrompt: cfg.statusPrompt,
        };
        let next: SparkStatus;
        try {
          next = await generateSparkStatus(ctx.settings, input, prev, chat.messages.length);
        } catch (err) {
          if (isAbortError(err)) return;
          const lastUser = [...chat.messages].reverse().find((m) => m.role === 'user');
          next = fallbackStatusUpdate(prev, lastUser?.content ?? '', chat.messages.length);
          if (opts?.manual) {
            useUi.getState().toast(`Status tracker used the built-in fallback: ${errorMessage(err)}`, 'info');
          }
        }
        const cur = currentChat(chatId);
        if (cur) {
          const sp = cur.spark ?? { matchedAt: cur.createdAt, follows: 0 };
          putChat({ ...cur, spark: { ...sp, status: next } }, { touch: false });
        }
      } finally {
        statusRunning.delete(chatId);
        useLibrary.setState({ sparkBusy: active.size > 0 || statusRunning.size > 0 });
      }
    },

    markSeen: (chatId) => {
      const chat = currentChat(chatId);
      if (!chat) return;
      const last = chat.messages[chat.messages.length - 1];
      if (!last || last.role !== 'assistant') return;
      const sp = chat.spark ?? { matchedAt: chat.createdAt, follows: 0 };
      if ((sp.seenAt ?? 0) >= last.createdAt) return;
      putChat({ ...chat, spark: { ...sp, seenAt: Date.now() } }, { touch: false });
    },

    unmatch: (chatId) => {
      const chat = currentChat(chatId);
      if (!chat) return;
      controllers.get(chatId)?.abort();
      controllers.delete(chatId);
      active.delete(chatId);
      useLibrary.setState({ chats: useLibrary.getState().chats.filter((c) => c.id !== chatId), sparkBusy: active.size > 0 });
      void dbDelete('chats', chatId).catch(() => undefined);
      const st = useSettings.getState();
      const cfg = st.spark ?? DEFAULT_SPARK;
      if (cfg.swiped?.[chat.characterId]) {
        const swiped = { ...cfg.swiped };
        delete swiped[chat.characterId];
        st.update({ spark: { ...cfg, swiped } });
      }
      set((s) => ({
        activeChatId: s.activeChatId === chatId ? null : s.activeChatId,
        match: s.match?.chatId === chatId ? null : s.match,
      }));
    },

    resetDeck: () => {
      const st = useSettings.getState();
      const cfg = st.spark ?? DEFAULT_SPARK;
      st.update({ spark: { ...cfg, swiped: {} } });
    },

    proactiveTick: () => {
      const cfg = useSettings.getState().spark ?? DEFAULT_SPARK;
      if (!cfg.doubleText) return;
      const st = get();
      const now = Date.now();
      const delayMs = Math.max(20, cfg.doubleTextDelay) * 1000;
      const picks = useLibrary
        .getState()
        .chats.filter((c) => c.mode === 'spark' && c.messages.length > 0)
        .filter((c) => {
          const last = c.messages[c.messages.length - 1];
          if (last.role !== 'assistant') return false;
          if ((c.spark?.follows ?? 0) >= cfg.maxFollows) return false;
          if (now - last.createdAt < delayMs) return false;
          if (st.busy[c.id] || st.typing[c.id]) return false;
          if (now - (lastFailAt.get(c.id) ?? 0) < 5 * 60 * 1000) return false;
          return true;
        })
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 2);
      for (const c of picks) void get().followUp(c.id);
    },

    updateProfile: async (charId, patch) => {
      const char = useLibrary.getState().cards.find((c) => c.id === charId);
      if (!char) return;
      const base = deriveProfile(char);
      const merged: DatingProfile =
        normalizeDatingProfile({
          ...base,
          ...patch,
          interests: patch.interests ?? base.interests,
        }) ?? base;
      await useLibrary.getState().updateCard(charId, { dating: merged });
    },

    ensureProfile: async (charId) => {
      const existing = profileJobs.get(charId);
      if (existing) return existing;
      const job = (async () => {
        const char0 = useLibrary.getState().cards.find((c) => c.id === charId);
        if (!char0 || char0.dating) return; // already AI-written or edited by hand
        const settings = useSettings.getState();
        const derived = deriveProfile(char0);
        const lore = (char0.lorebook?.entries ?? [])
          .filter((e) => e.enabled && e.content.trim())
          .slice(0, 10)
          .map((e) => `${e.name}: ${e.content.replace(/\s+/g, ' ').slice(0, 220)}`)
          .join('\n');
        try {
          const draft = await generateSparkProfile(settings, {
            charName: char0.name,
            description: char0.description,
            personality: char0.personality,
            scenario: char0.scenario,
            tags: char0.tags,
            skin: derived.skin ?? 'spark',
            mode: 'card',
            firstMes: char0.firstMes,
            mesExample: char0.mesExample,
            systemPrompt: char0.systemPrompt,
            lorebook: lore || undefined,
          });
          const cur = useLibrary.getState().cards.find((c) => c.id === charId);
          if (!cur || cur.dating) return; // user saved their own edit meanwhile — keep it
          const merged: DatingProfile = {
            age: draft.age ?? derived.age,
            tagline: draft.tagline || derived.tagline,
            bio: draft.bio || derived.bio,
            interests: draft.interests.length > 0 ? draft.interests : derived.interests,
            lookingFor: draft.lookingFor || derived.lookingFor,
            skin: derived.skin ?? 'spark',
            ...(draft.hidden ? { hidden: draft.hidden } : {}),
          };
          await useLibrary.getState().updateCard(charId, { dating: merged });
        } catch {
          /* keep the derived profile when the model or route is unavailable */
        }
      })().finally(() => profileJobs.delete(charId));
      profileJobs.set(charId, job);
      return job;
    },

    stopAll: () => {
      for (const c of controllers.values()) c.abort();
      controllers.clear();
      active.clear();
      statusRunning.clear();
      useLibrary.setState({ sparkBusy: false });
      set({ typing: {}, busy: {} });
    },
  };
});
