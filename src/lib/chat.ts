import type { Character, Chat, ChatMessage } from '../types';
import { clamp, uid } from './util';
import type { HistoryTurn } from './prompt';

/** All greeting variants for a character: the first message followed by alternate greetings. */
export function greetingSwipes(char: Character): string[] {
  const list: string[] = [];
  for (const g of [char.firstMes, ...char.alternateGreetings]) {
    if (typeof g === 'string' && g.trim()) list.push(g);
  }
  return list;
}

export interface SyncGreetingOptions {
  /**
   * Texts of openings the player just wrote or changed. A chat that has not started yet (only the
   * greeting, no conversation) jumps to one of them, so the greeting you just wrote is what you see.
   */
  focusTexts?: string[];
}

/**
 * Refreshes a chat's greeting message from the character's *current* openings (first message +
 * alternate greetings) after the card was edited and saved. Keeps the opening the chat is on when it
 * still exists (unless the chat is fresh and the player just edited a specific opening — then it jumps
 * to that one), and adds a greeting to chats that were started before the card had a first message.
 * Returns null when nothing changes.
 */
export function syncChatGreetings(chat: Chat, char: Character, opts?: SyncGreetingOptions): Chat | null {
  const swipes = greetingSwipes(char);
  if (swipes.length === 0) return null;
  const focus = (opts?.focusTexts ?? []).map((t) => (t ?? '').trim()).filter(Boolean);
  const fresh = chat.messages.every((m) => m.greeting === true);
  const focusIndex = (): number => {
    if (!fresh) return -1;
    for (const t of focus) {
      const at = swipes.indexOf(t);
      if (at !== -1) return at;
    }
    return -1;
  };

  const gi = chat.messages.findIndex((m) => m.greeting === true);
  if (gi === -1) {
    const greeting: ChatMessage = {
      id: uid('msg'),
      role: 'assistant',
      content: swipes[0],
      swipes,
      swipeIndex: 0,
      greeting: true,
      createdAt: chat.createdAt,
    };
    return { ...chat, messages: [greeting, ...chat.messages], updatedAt: Date.now() };
  }
  const first = chat.messages[gi];
  const old = first.swipes ?? [];
  const focused = focusIndex();
  if (focused === -1 && old.length === swipes.length && old.every((s, i) => s === swipes[i])) return null;
  let idx = clamp(first.swipeIndex ?? 0, 0, swipes.length - 1);
  if (focused !== -1) {
    idx = focused;
  } else if (old[idx] !== swipes[idx]) {
    // if the opening that was showing still exists somewhere in the new list, stay on it
    const same = swipes.indexOf(first.content);
    if (same !== -1) idx = same;
  }
  const messages = chat.messages.slice();
  messages[gi] = { ...first, swipes, swipeIndex: idx, content: swipes[idx] };
  return { ...chat, messages, updatedAt: Date.now() };
}

export function createChat(char: Character, greetingIndex = 0): Chat {
  const now = Date.now();
  const swipes = greetingSwipes(char);
  const messages: ChatMessage[] = [];
  if (swipes.length > 0) {
    const idx = clamp(greetingIndex, 0, swipes.length - 1);
    messages.push({
      id: uid('msg'),
      role: 'assistant',
      content: swipes[idx],
      swipes,
      swipeIndex: idx,
      greeting: true,
      createdAt: now,
    });
  }
  return {
    id: uid('chat'),
    characterId: char.id,
    title: 'New chat',
    createdAt: now,
    updatedAt: now,
    messages,
  };
}

/** Turns stored messages into role/content turns for the prompt (skips pending, hidden, system, empties). */
export function visibleHistory(messages: ChatMessage[]): HistoryTurn[] {
  const out: HistoryTurn[] = [];
  for (const m of messages) {
    if (m.hidden || m.pending) continue;
    if (m.role === 'system') continue;
    if (!m.content.trim()) continue;
    out.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
  }
  return out;
}

export function chatDisplayTitle(chat: Chat, char?: Character): string {
  const t = chat.title.trim();
  if (t && t !== 'New chat') return t;
  return char ? `New story with ${char.name}` : 'New chat';
}

export function makeMessage(role: ChatMessage['role'], content: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id: uid('msg'), role, content, createdAt: Date.now(), ...extra };
}

/** Picks a one-line preview for chat lists. */
export function chatPreview(chat: Chat): string {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i];
    if (m.hidden || !m.content.trim()) continue;
    const who = m.role === 'user' ? 'You: ' : '';
    return who + m.content.replace(/\s+/g, ' ').trim().slice(0, 90);
  }
  return 'No messages yet';
}
