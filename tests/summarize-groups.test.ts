import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SUMMARIZE,
  SUMMARIZE_LIMITS,
  clampSummarize,
  planRecapGroups,
  recapEligible,
  recapSplit,
  recapsPromptText,
} from '../src/lib/summarize';
import type { Chat, ChatMessage, ChatRecap, SummarizeConfig } from '../src/types';

let seq = 0;
const msg = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `m${++seq}`,
  role: seq % 2 === 1 ? 'user' : 'assistant',
  content: `message ${seq}`,
  createdAt: seq,
  ...over,
});

const chatWith = (messages: ChatMessage[], recaps?: ChatRecap[]): Chat => ({
  id: 'c1',
  characterId: 'char1',
  title: 'Test',
  createdAt: 0,
  updatedAt: 0,
  messages,
  recaps,
});

const cfg = (over: Partial<SummarizeConfig> = {}): SummarizeConfig => ({
  ...DEFAULT_SUMMARIZE,
  enabled: true,
  ...over,
});

describe('summarize — grouped recaps defaults', () => {
  it('ships keepRecent 10, groupSize 5 and clamps groupSize to 2..20', () => {
    expect(DEFAULT_SUMMARIZE.keepRecent).toBe(10);
    expect(DEFAULT_SUMMARIZE.groupSize).toBe(5);
    expect(SUMMARIZE_LIMITS.groupSize).toEqual({ min: 2, max: 20 });
    expect(clampSummarize(cfg({ groupSize: 1 })).groupSize).toBe(2);
    expect(clampSummarize(cfg({ groupSize: 99 })).groupSize).toBe(20);
    expect(clampSummarize(cfg({ groupSize: 7.4 })).groupSize).toBe(7);
    // a saved config from before groupSize existed gets the default
    const legacy = { ...DEFAULT_SUMMARIZE } as Partial<SummarizeConfig>;
    delete legacy.groupSize;
    expect(clampSummarize(legacy as SummarizeConfig).groupSize).toBe(5);
  });
});

describe('summarize — grouping 30 messages into groups of 5', () => {
  it('keeps the newest 10 verbatim and makes 4 groups of 5 from the first 20', () => {
    const messages = Array.from({ length: 30 }, () => msg());
    const plan = planRecapGroups(chatWith(messages), cfg());
    expect(plan.uncovered).toBe(30);
    expect(plan.keep).toHaveLength(10);
    expect(plan.keep.map((m) => m.id)).toEqual(messages.slice(20).map((m) => m.id));
    expect(plan.groups).toHaveLength(4);
    expect(plan.groups.map((g) => g.length)).toEqual([5, 5, 5, 5]);
    expect(plan.groups.map((g) => g[0].id)).toEqual([messages[0].id, messages[5].id, messages[10].id, messages[15].id]);
    expect(plan.groups.map((g) => g[4].id)).toEqual([messages[4].id, messages[9].id, messages[14].id, messages[19].id]);
    expect(plan.toSummarize).toHaveLength(20);
    expect(plan.remainder).toEqual([]);
    expect(plan.coveredSoFar).toBe(0);
    expect(plan.rebuild).toBe(false);
  });

  it('leaves a partial leftover waiting (33 messages → 4 groups of 5 + 3 waiting + 10 keep)', () => {
    const messages = Array.from({ length: 33 }, () => msg());
    const plan = planRecapGroups(chatWith(messages), cfg());
    expect(plan.groups).toHaveLength(4);
    expect(plan.toSummarize).toHaveLength(20);
    expect(plan.remainder.map((m) => m.id)).toEqual(messages.slice(20, 23).map((m) => m.id));
    expect(plan.keep.map((m) => m.id)).toEqual(messages.slice(23).map((m) => m.id));
    expect(plan.uncovered).toBe(33);
  });

  it('a big backlog (50 unsummarized old messages) becomes 10 groups of 5 (10 kept), nothing folded into one lump', () => {
    const messages = Array.from({ length: 60 }, () => msg()); // 50 old + 10 keep
    const plan = planRecapGroups(chatWith(messages), cfg());
    expect(plan.groups).toHaveLength(10);
    expect(plan.groups.every((g) => g.length === 5)).toBe(true);
    expect(plan.toSummarize).toHaveLength(50);
    expect(plan.keep).toHaveLength(10);
    expect(plan.remainder).toEqual([]);
  });

  it('continues from the last recap anchor: only messages after it are grouped', () => {
    const messages = Array.from({ length: 33 }, () => msg());
    const firstRecap: ChatRecap = { id: 'r1', text: 'Recap one.', lastId: messages[9].id, covered: 10, createdAt: 1 };
    const plan = planRecapGroups(chatWith(messages, [firstRecap]), cfg());
    expect(plan.coveredSoFar).toBe(10);
    expect(plan.previousRecaps).toHaveLength(1);
    expect(plan.uncovered).toBe(23);
    // old = 23 - 10 keep = 13 → 2 full groups (10 messages) + 3 waiting
    expect(plan.groups).toHaveLength(2);
    expect(plan.groups[0][0].id).toBe(messages[10].id);
    expect(plan.groups[1][4].id).toBe(messages[19].id);
    expect(plan.remainder.map((m) => m.id)).toEqual(messages.slice(20, 23).map((m) => m.id));
    expect(plan.keep.map((m) => m.id)).toEqual(messages.slice(23).map((m) => m.id));
  });

  it('a stale recap list rebuilds from the oldest message', () => {
    const messages = Array.from({ length: 25 }, () => msg());
    const stale: ChatRecap = { id: 'r1', text: 'old', lastId: messages[4].id, covered: 5, createdAt: 1, stale: true };
    const plan = planRecapGroups(chatWith(messages, [stale]), cfg());
    expect(plan.rebuild).toBe(true);
    expect(plan.previousRecaps).toEqual([]);
    expect(plan.coveredSoFar).toBe(0);
    // 25 -> old 15 -> 3 groups of 5, keep 10
    expect(plan.groups).toHaveLength(3);
    expect(plan.groups[0][0].id).toBe(messages[0].id);
    expect(plan.keep).toHaveLength(10);
  });

  it('ignores hidden, pending, system and empty messages, and respects custom groupSize/keepRecent', () => {
    const messages: ChatMessage[] = [];
    for (let i = 0; i < 12; i++) messages.push(msg());
    messages.push(msg({ hidden: true }));
    messages.push(msg({ pending: true }));
    messages.push(msg({ role: 'system' }));
    messages.push(msg({ content: '   ' }));
    const plan = planRecapGroups(chatWith(messages), cfg({ keepRecent: 4, groupSize: 3 }));
    expect(plan.uncovered).toBe(12);
    expect(plan.keep).toHaveLength(4);
    // old = 8 → 2 groups of 3 (6) + remainder 2
    expect(plan.groups).toHaveLength(2);
    expect(plan.toSummarize).toHaveLength(6);
    expect(plan.remainder).toHaveLength(2);
  });

  it('no complete group yet → groups empty (nothing gets summarized early)', () => {
    const messages = Array.from({ length: 14 }, () => msg()); // old 4 < groupSize 5
    const plan = planRecapGroups(chatWith(messages), cfg());
    expect(plan.groups).toEqual([]);
    expect(plan.remainder).toHaveLength(4);
    expect(plan.keep).toHaveLength(10);
  });
});

describe('summarize — recaps still replace only covered messages', () => {
  it('after recapping 4 groups, the prompt keeps remainder + newest messages and the 4 numbered recaps', () => {
    const messages = Array.from({ length: 33 }, () => msg());
    const plan = planRecapGroups(chatWith(messages), cfg());
    let lastId = messages[0].id;
    const recaps: ChatRecap[] = plan.groups.map((g, i) => {
      lastId = g[g.length - 1].id;
      return { id: `r${i + 1}`, text: `Recap ${i + 1}`, lastId, covered: g.length, createdAt: i };
    });
    const split = recapSplit(chatWith(messages, recaps), true);
    expect(split.kept).toHaveLength(13); // 3 remainder + 10 keep
    expect(split.kept[0].id).toBe(messages[20].id);
    expect(split.summary).toBe(recapsPromptText(recaps));
    expect(split.summary).toContain('1. (5 messages) Recap 1');
    expect(split.summary).toContain('4. (5 messages) Recap 4');
    expect(recapEligible(messages[0])).toBe(true);
  });
});
