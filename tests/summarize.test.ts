import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveTarget } from '../src/lib/llm';
import { DEFAULT_SETTINGS, builtinPresets } from '../src/lib/presets';
import {
  DEFAULT_SUMMARIZE,
  DEFAULT_SUMMARIZE_PROMPT,
  LEGACY_SUMMARIZE_PROMPTS,
  RECAP_REASONING,
  activeRecaps,
  formatTranscript,
  recapCoveredIds,
  recapReasoning,
  recapSplit,
  recapsPromptText,
  summarizeMessages,
} from '../src/lib/summarize';
import { DEFAULT_SETTINGS as BASE_SETTINGS } from '../src/lib/presets';
import { mergePersistedSettings } from '../src/store/settings';
import type { Chat, ChatMessage, Settings } from '../src/types';

const msg = (id: string, role: ChatMessage['role'], content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  role,
  content,
  createdAt: 1,
  ...extra,
});

describe('summarize — transcript & recap split', () => {
  it('formats a transcript with the character and user names', () => {
    const out = formatTranscript([msg('1', 'assistant', 'Hello there'), msg('2', 'user', 'Hi')], 'Mirelle', 'Hakai');
    expect(out).toBe('Mirelle: Hello there\nHakai: Hi');
  });

  it('keeps the newest lines when the transcript is too long for one request', () => {
    const many = Array.from({ length: 40 }, (_, i) => msg(`m${i}`, 'user', `line ${i} ` + 'x'.repeat(600)));
    const out = formatTranscript(many, 'C', 'U');
    const lines = out.split('\n');
    const firstKept = Number(/^U: line (\d+) /.exec(lines[0])?.[1]);
    expect(Number.isFinite(firstKept)).toBe(true);
    expect(firstKept).toBeGreaterThan(0); // the oldest lines were dropped
    expect(lines[lines.length - 1].startsWith('U: line 39 ')).toBe(true); // newest kept, order preserved
    expect(out).not.toContain('line 0 ');
    expect(out.length).toBeLessThanOrEqual(12000);
  });

  it('recapSplit drops covered messages only when enabled and the anchor still exists', () => {
    const chat: Chat = {
      id: 'c',
      characterId: 'x',
      title: 't',
      createdAt: 1,
      updatedAt: 1,
      messages: [
        msg('a', 'assistant', 'A'),
        msg('b', 'user', 'B'),
        msg('c', 'assistant', 'C'),
        msg('d', 'user', 'D'),
      ],
      recaps: [{ id: 'r1', text: 'RECAP', lastId: 'b', covered: 2, createdAt: 1 }],
    };
    expect(recapSplit(chat, false).summary).toBeUndefined();
    expect(recapSplit(chat, false).kept).toHaveLength(4);
    const on = recapSplit(chat, true);
    expect(on.summary).toBe('1. (2 messages) RECAP');
    expect(on.kept.map((m) => m.id)).toEqual(['c', 'd']);
    const orphan = recapSplit({ ...chat, recaps: [{ ...chat.recaps![0], lastId: 'gone' }] }, true);
    expect(orphan.summary).toBeUndefined();
    expect(orphan.kept).toHaveLength(4);
  });

  it('sends the whole recap list as a numbered list and keeps messages after the last anchor', () => {
    const chat: Chat = {
      id: 'c',
      characterId: 'x',
      title: 't',
      createdAt: 1,
      updatedAt: 1,
      messages: [
        msg('a', 'assistant', 'A'),
        msg('b', 'user', 'B'),
        msg('c', 'assistant', 'C'),
        msg('d', 'user', 'D'),
        msg('e', 'assistant', 'E'),
        msg('f', 'user', 'F'),
      ],
      recaps: [
        { id: 'r1', text: 'First block.', lastId: 'b', covered: 2, createdAt: 1 },
        { id: 'r2', text: 'Second block.', lastId: 'd', covered: 2, createdAt: 2 },
      ],
    };
    const split = recapSplit(chat, true);
    expect(split.summary).toBe('1. (2 messages) First block.\n2. (2 messages) Second block.');
    expect(split.kept.map((m) => m.id)).toEqual(['e', 'f']);
    expect(recapsPromptText(chat.recaps!)).toBe(split.summary);
    expect(activeRecaps(chat)).toMatchObject({ covered: 4, anchor: 3 });
    // one stale recap invalidates the whole list until it is rebuilt
    const stale = { ...chat, recaps: [chat.recaps![0], { ...chat.recaps![1], stale: true }] };
    expect(activeRecaps(stale)).toBeNull();
    expect(recapSplit(stale, true).summary).toBeUndefined();
    expect(recapSplit(stale, true).kept).toHaveLength(6);
  });
});

describe('summarizeMessages — request shape', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends one non-streaming, low-temperature request with prompt, earlier recap and transcript', async () => {
    const calls: { url: string; body: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: any) => {
        calls.push({ url, body: JSON.parse(init.body) });
        return new Response(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content: '  The recap text.  ' }, finish_reason: 'stop' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      connections: [
        {
          id: 'c_main',
          name: 'OpenRouter',
          provider: 'openrouter',
          baseUrl: 'https://openrouter.ai/api/v1',
          apiKey: 'sk-test',
          model: 'test/model',
        },
      ],
      activeConnectionId: 'c_main',
      taskRoutes: { summarize: { connectionId: null, model: '' } },
      presets: builtinPresets(),
      stream: true,
    };
    const text = await summarizeMessages(settings, {
      charName: 'Mirelle',
      userName: 'Hakai',
      messages: [msg('1', 'assistant', '*Rain.* “You came.”'), msg('2', 'user', 'I did.')],
      previous: 'OLD RECAP',
      cfg: { ...DEFAULT_SUMMARIZE, maxWords: 180 },
    });
    expect(text).toBe('The recap text.');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const b = calls[0].body;
    expect(b.stream).toBe(false);
    expect(b.temperature).toBe(0.3);
    expect(b.messages[0].role).toBe('system');
    expect(b.messages[0].content).toContain('story archivist');
    expect(b.messages[0].content).toContain('under 180 words');
    expect(b.messages[0].content).not.toContain('{{char}}');
    expect(b.messages[1].content).toContain('OLD RECAP');
    expect(b.messages[1].content).toContain('Mirelle: *Rain.* “You came.”');
    expect(b.messages[1].content).toContain('Hakai: I did.');
    // recaps follow the global reasoning switch but only get a minimal amount of thinking
    expect(b.reasoning).toEqual({ effort: 'minimal' });
    // base for a 180-word recap is max(1800, 180*3+800=1340) = 1800 + minimal headroom 800
    expect(b.max_tokens).toBe(2600);
  });

  it('clamps recap length settings and rejects an empty reply', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '   ' }, finish_reason: 'stop' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      connections: [{ id: 'c1', name: 'OR', provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-test', model: 'm' }],
      activeConnectionId: 'c1',
      presets: builtinPresets(),
    };
    await expect(
      summarizeMessages(settings, {
        charName: 'C',
        userName: 'U',
        messages: [msg('1', 'user', 'hi')],
        cfg: { ...DEFAULT_SUMMARIZE, maxWords: 5 },
      }),
    ).rejects.toThrow(/empty recap/i);
  });

  it('routes the recap to the assigned connection / cheaper model', async () => {
    const calls: { url: string; body: any; headers: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: any) => {
        calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
        return new Response(
          JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Cheap recap.' }, finish_reason: 'stop' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      connections: [
        { id: 'main', name: 'Main', provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-main', model: 'strong/model' },
        { id: 'cheap', name: 'Cheap', provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'small/model' },
      ],
      activeConnectionId: 'main',
      taskRoutes: { summarize: { connectionId: 'cheap', model: '' } },
      reasoningEffort: 'high',
      thinkingBudget: 2048,
      presets: builtinPresets(),
    };
    await summarizeMessages(settings, {
      charName: 'Mirelle',
      userName: 'Hakai',
      messages: [msg('1', 'user', 'hello there')],
      cfg: DEFAULT_SUMMARIZE,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://127.0.0.1:11434/v1/chat/completions');
    expect(calls[0].body.model).toBe('small/model');
    expect('reasoning' in calls[0].body).toBe(false);
    expect(calls[0].headers.Authorization).toBeUndefined();
    // chat itself still targets the active connection
    expect(resolveTarget(settings).connectionId).toBe('main');
  });
});

describe('recapCoveredIds (bubbles hidden from the prompt)', () => {
  const msg = (id: string, role: string, content: string, extra: Record<string, unknown> = {}) =>
    ({ id, role, content, createdAt: 0, ...extra }) as any;
  const chat: any = {
    id: 'c',
    characterId: 'k',
    title: 't',
    createdAt: 0,
    updatedAt: 0,
    messages: [
      msg('m1', 'assistant', 'One'),
      msg('m2', 'user', 'Two'),
      msg('m3', 'system', 'system note'),
      msg('m4', 'assistant', 'Three'),
      msg('m5', 'user', 'Four'),
      msg('m6', 'assistant', 'Five'),
      msg('m7', 'user', '   '), // empty → not eligible
      msg('m8', 'assistant', 'Hidden', { hidden: true }),
      msg('m9', 'assistant', 'Six'),
    ],
    recaps: [{ id: 'r1', text: 'Recap text', lastId: 'm4', covered: 3, createdAt: 1 }],
  };

  it('marks every eligible message up to the last recap anchor as covered', () => {
    expect([...recapCoveredIds(chat, true)]).toEqual(['m1', 'm2', 'm4']);
    // a second recap further down extends the covered range
    const two = { ...chat, recaps: [...chat.recaps, { id: 'r2', text: 'More.', lastId: 'm6', covered: 2, createdAt: 2 }] };
    expect([...recapCoveredIds(two, true)]).toEqual(['m1', 'm2', 'm4', 'm5', 'm6']);
  });

  it('returns nothing when the extension is off, a recap is stale/empty or the anchor is gone', () => {
    expect(recapCoveredIds(chat, false).size).toBe(0);
    expect(recapCoveredIds({ ...chat, recaps: [{ ...chat.recaps[0], stale: true }] }, true).size).toBe(0);
    expect(recapCoveredIds({ ...chat, recaps: [{ ...chat.recaps[0], text: '  ' }] }, true).size).toBe(0);
    expect(recapCoveredIds({ ...chat, recaps: [{ ...chat.recaps[0], lastId: 'gone' }] }, true).size).toBe(0);
    expect(recapCoveredIds({ ...chat, recaps: undefined }, true).size).toBe(0);
  });
});

describe('recap prompt — mature content is summarised, never refused', () => {
  it('the default prompt tells the model to keep NSFW content, not lecture or refuse', () => {
    expect(DEFAULT_SUMMARIZE_PROMPT).toContain('story archivist');
    expect(DEFAULT_SUMMARIZE_PROMPT).toMatch(/private, fictional roleplay/i);
    expect(DEFAULT_SUMMARIZE_PROMPT).toMatch(/profanity, vulgar language, explicit sexual content/i);
    expect(DEFAULT_SUMMARIZE_PROMPT).toMatch(/never refuse, never lecture, never soften, censor or moralise/i);
    expect(DEFAULT_SUMMARIZE_PROMPT).toMatch(/Never output warnings, apologies, disclaimers/i);
    expect(DEFAULT_SUMMARIZE_PROMPT).toMatch(/A recap that refuses or omits mature content breaks the story/i);
    expect(DEFAULT_SUMMARIZE_PROMPT).toMatch(/intimate or sexual events, kinks, fetishes/i);
  });

  it('both older defaults (plain and NSFW single-recap) are recognised as legacy prompts', () => {
    expect(LEGACY_SUMMARIZE_PROMPTS).toHaveLength(2);
    expect(LEGACY_SUMMARIZE_PROMPTS[1]).toMatch(/never refuse, never lecture/);
    expect(LEGACY_SUMMARIZE_PROMPTS[1]).toMatch(/merge it with the new transcript/);
    expect(DEFAULT_SUMMARIZE_PROMPT).toMatch(/Cover both sides of the conversation/i);
    expect(DEFAULT_SUMMARIZE_PROMPT).toMatch(/numbered recap in the chat's recap list/i);
    expect(DEFAULT_SUMMARIZE_PROMPT).toMatch(/write only the recap for this new block/i);
  });

  it('an older default recap prompt in saved settings is upgraded; a custom prompt is kept', () => {
    const old = mergePersistedSettings(
      { ...BASE_SETTINGS, presets: builtinPresets() },
      { extensions: { ...BASE_SETTINGS.extensions, summarize: { ...DEFAULT_SUMMARIZE, prompt: LEGACY_SUMMARIZE_PROMPTS[0] } } },
    );
    expect(old.extensions.summarize.prompt).toBe(DEFAULT_SUMMARIZE_PROMPT);
    const custom = mergePersistedSettings(
      { ...BASE_SETTINGS, presets: builtinPresets() },
      { extensions: { ...BASE_SETTINGS.extensions, summarize: { ...DEFAULT_SUMMARIZE, prompt: 'My own recap rules.' } } },
    );
    expect(custom.extensions.summarize.prompt).toBe('My own recap rules.');
  });
});

describe('recapReasoning (recaps think only a little)', () => {
  it('Off stays Off; every other effort is clamped to minimal', () => {
    expect(recapReasoning({ reasoningEffort: 'off', thinkingBudget: 0 })).toEqual({ reasoningEffort: 'off', thinkingBudget: 0 });
    expect(recapReasoning({ reasoningEffort: 'auto', thinkingBudget: 0 })).toEqual({ reasoningEffort: 'minimal', thinkingBudget: 0 });
    expect(recapReasoning({ reasoningEffort: 'high', thinkingBudget: 0 })).toEqual({ reasoningEffort: 'minimal', thinkingBudget: 0 });
    expect(recapReasoning({ reasoningEffort: 'medium', thinkingBudget: 0 })).toEqual({ reasoningEffort: 'minimal', thinkingBudget: 0 });
    expect(RECAP_REASONING).toEqual({ effort: 'minimal', budgetCap: 1024 });
  });

  it('a thinking budget is capped for recaps (budget wins over effort on the wire)', () => {
    expect(recapReasoning({ reasoningEffort: 'high', thinkingBudget: 4096 })).toEqual({ reasoningEffort: 'auto', thinkingBudget: 1024 });
    expect(recapReasoning({ reasoningEffort: 'low', thinkingBudget: 300 })).toEqual({ reasoningEffort: 'auto', thinkingBudget: 300 });
  });

  it('a recap request with a big global budget sends the capped budget and matching headroom', async () => {
    const calls: any[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: any) => {
        calls.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Recap.' }, finish_reason: 'stop' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      reasoningEffort: 'high',
      thinkingBudget: 4096,
      connections: [{ id: 'c1', name: 'OR', provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk', model: 'm' }],
      activeConnectionId: 'c1',
      presets: builtinPresets(),
    };
    await summarizeMessages(settings, {
      charName: 'Mirelle',
      userName: 'Hakai',
      messages: [msg('1', 'assistant', 'Hi.'), msg('2', 'user', 'Hello.')],
      cfg: { ...DEFAULT_SUMMARIZE, maxWords: 220 },
    });
    expect(calls[0].reasoning).toEqual({ max_tokens: 1024 });
    expect(calls[0].max_tokens).toBeGreaterThanOrEqual(1800 + 1024);
  });
});
