import { describe, expect, it } from 'vitest';
import { blankCharacter } from '../src/lib/card';
import { chatDisplayTitle, createChat, greetingSwipes, syncChatGreetings, visibleHistory } from '../src/lib/chat';
import type { ChatMessage } from '../src/types';

function char() {
  return {
    ...blankCharacter(),
    name: 'Mirelle',
    firstMes: 'First greeting',
    alternateGreetings: ['Alt one', 'Alt two', '   '],
  };
}

describe('chat helpers', () => {
  it('collects greeting swipes, skipping empty alternates', () => {
    expect(greetingSwipes(char())).toEqual(['First greeting', 'Alt one', 'Alt two']);
  });

  it('creates a chat whose first message holds every greeting as swipes', () => {
    const c = createChat(char(), 1);
    expect(c.messages).toHaveLength(1);
    const first = c.messages[0];
    expect(first.role).toBe('assistant');
    expect(first.swipes).toEqual(['First greeting', 'Alt one', 'Alt two']);
    expect(first.swipeIndex).toBe(1);
    expect(first.content).toBe('Alt one');
    expect(chatDisplayTitle(c, char())).toBe('New story with Mirelle');
  });

  it('creates an empty chat when the character has no greeting', () => {
    const c = createChat({ ...blankCharacter(), name: 'Blank', firstMes: '', alternateGreetings: [] });
    expect(c.messages).toHaveLength(0);
  });

  it('filters pending, hidden, empty and system messages out of the prompt history', () => {
    const msgs: ChatMessage[] = [
      { id: '1', role: 'assistant', content: 'greeting', createdAt: 1 },
      { id: '2', role: 'user', content: 'hello', createdAt: 2 },
      { id: '3', role: 'assistant', content: 'partial…', createdAt: 3, pending: true },
      { id: '4', role: 'system', content: 'note', createdAt: 4 },
      { id: '5', role: 'assistant', content: 'hidden', createdAt: 5, hidden: true },
      { id: '6', role: 'user', content: '   ', createdAt: 6 },
    ];
    expect(visibleHistory(msgs)).toEqual([
      { role: 'assistant', content: 'greeting' },
      { role: 'user', content: 'hello' },
    ]);
  });
});

describe('syncChatGreetings (refresh a chat after the card’s openings were edited)', () => {
  it('rebuilds the greeting swipes from the card and keeps the opening that was showing', () => {
    const c = createChat(char(), 1); // showing "Alt one"
    const edited = { ...char(), firstMes: 'First greeting', alternateGreetings: ['Alt one (rewritten)', 'Alt two', 'Alt three'] };
    const next = syncChatGreetings(c, edited)!;
    expect(next).not.toBeNull();
    expect(next.messages[0].swipes).toEqual(['First greeting', 'Alt one (rewritten)', 'Alt two', 'Alt three']);
    // "Alt one" no longer exists verbatim → stays on the same index
    expect(next.messages[0].swipeIndex).toBe(1);
    expect(next.messages[0].content).toBe('Alt one (rewritten)');
    expect(next.messages).toHaveLength(c.messages.length);
  });

  it('follows the current text when the edited opening was moved in the list', () => {
    const c = createChat(char(), 2); // showing "Alt two"
    const edited = { ...char(), alternateGreetings: ['New first alt', 'Alt one', 'Alt two'] };
    const next = syncChatGreetings(c, edited)!;
    expect(next.messages[0].swipes).toEqual(['First greeting', 'New first alt', 'Alt one', 'Alt two']);
    expect(next.messages[0].swipeIndex).toBe(3);
    expect(next.messages[0].content).toBe('Alt two');
  });

  it('returns null when the openings did not change, and adds a greeting to a chat without one', () => {
    const c = createChat(char(), 0);
    expect(syncChatGreetings(c, char())).toBeNull();
    const bare = { ...char(), firstMes: '', alternateGreetings: [] };
    const chat = createChat(bare, 0);
    expect(chat.messages).toHaveLength(0);
    const next = syncChatGreetings(chat, char())!;
    expect(next.messages[0].greeting).toBe(true);
    expect(next.messages[0].content).toBe('First greeting');
    expect(next.messages[0].swipes).toEqual(['First greeting', 'Alt one', 'Alt two']);
  });

  it('keeps later messages intact', () => {
    const c = createChat(char(), 0);
    c.messages.push({ id: 'm2', role: 'user', content: 'Hello there', createdAt: 1 });
    c.messages.push({ id: 'm3', role: 'assistant', content: 'Hi', createdAt: 2 });
    const next = syncChatGreetings(c, { ...char(), alternateGreetings: ['Only alt'] })!;
    expect(next.messages.slice(1).map((m) => m.id)).toEqual(['m2', 'm3']);
    expect(next.messages[2].content).toBe('Hi');
    expect(next.messages[0].swipes).toEqual(['First greeting', 'Only alt']);
  });
});

describe('syncChatGreetings — focus on what the player just changed', () => {
  it('jumps a fresh chat to the opening that was just written/edited', () => {
    const c = createChat(char(), 0);
    const edited = { ...char(), alternateGreetings: ['Alt one', 'Alt two', 'Fresh alt'] };
    const next = syncChatGreetings(c, edited, { focusTexts: ['Fresh alt'] })!;
    expect(next.messages[0].swipeIndex).toBe(3);
    expect(next.messages[0].content).toBe('Fresh alt');
    // rewriting the first message jumps back to opening 1
    const back = syncChatGreetings(next, { ...edited, firstMes: 'New first' }, { focusTexts: ['New first'] })!;
    expect(back.messages[0].swipeIndex).toBe(0);
    expect(back.messages[0].content).toBe('New first');
    expect(back.messages[0].swipes?.[0]).toBe('New first');
  });

  it('refreshes swipes but does not jump once the chat has a conversation', () => {
    const c = createChat(char(), 0);
    c.messages.push({ id: 'u1', role: 'user', content: 'hi', createdAt: 1 });
    const edited = { ...char(), alternateGreetings: ['Alt one', 'Alt two', 'Fresh alt'] };
    const next = syncChatGreetings(c, edited, { focusTexts: ['Fresh alt'] })!;
    expect(next.messages[0].swipeIndex).toBe(0);
    expect(next.messages[0].swipes).toHaveLength(4);
  });

  it('ignores focus texts that are not openings of the card', () => {
    const c = createChat(char(), 0);
    const edited = { ...char(), firstMes: 'First message v2' };
    const next = syncChatGreetings(c, edited, { focusTexts: ['not an opening'] })!;
    expect(next.messages[0].content).toBe('First message v2'); // stayed on index 0, text refreshed
  });
});
