import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildGreetingPrompt,
  canonOpening,
  generateGreeting,
  greetingMaxTokens,
  originalOpenings,
  otherOpenings,
} from '../src/lib/greeting';
import { emptyLorebook } from '../src/lib/card';
import { DEFAULT_SETTINGS, builtinPresets } from '../src/lib/presets';
import type { Character, Settings } from '../src/types';

const char = (over: Partial<Character> = {}): Character => ({
  id: 'c1',
  name: 'Liana Moreau',
  description: 'A sharp-tongued herbalist of {{char}} who hides a soft heart. Lives above her shop, {{user}} is a regular.',
  personality: 'Witty, guarded, observant.',
  scenario: '{{user}} walks into the shop near closing time.',
  firstMes: '*Liana looks up from the mortar.* "We are closed."',
  alternateGreetings: ['*Morning.* "You again, {{user}}?"', 'Rain scene: "Take an umbrella."'],
  mesExample: '<START>\n{{user}}: Tea?\n{{char}}: "Only if you pay first."',
  systemPrompt: 'Keep her reply short.',
  postHistoryInstructions: 'Never write {{user}}.',
  creatorNotes: '',
  tags: ['fantasy', 'slow burn'],
  creator: '',
  characterVersion: '',
  talkativeness: '0.5',
  fav: false,
  lorebook: emptyLorebook(),
  source: 'manual',
  spec: 'everquill',
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

const settings: Settings = {
  ...DEFAULT_SETTINGS,
  userName: 'Jack',
  connections: [
    { id: 'c1', name: 'OR', provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-test', model: 'test/model' },
  ],
  activeConnectionId: 'c1',
  presets: builtinPresets(),
};

afterEach(() => vi.unstubAllGlobals());

describe('greeting prompt', () => {
  it('puts the whole card, the other openings and the idea into the system prompt', () => {
    const { messages } = buildGreetingPrompt({
      char: char(),
      userName: 'Jack',
      idea: 'First meeting on a rainy night, she is suspicious of me.',
      target: 'new',
      maxWords: 600,
    });
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    const sys = messages[0].content;
    // macros resolved inside card text
    expect(sys).toContain('herbalist of Liana Moreau');
    expect(sys).toContain('Jack walks into the shop near closing time');
    expect(sys).not.toMatch(/\{\{(char|user)\}\}/);
    // full card fields
    expect(sys).toContain('Witty, guarded, observant.');
    expect(sys).toContain('Keep her reply short.');
    expect(sys).toContain('Never write Jack.');
    expect(sys).toContain('"Only if you pay first."');
    expect(sys).toContain('Tags: fantasy, slow burn');
    // other openings as examples (first + both alternates for a new greeting)
    expect(sys).toContain('--- Opening 1 ---');
    expect(sys).toContain('"We are closed."');
    expect(sys).toContain('"You again, Jack?"');
    expect(sys).toContain('"Take an umbrella."');
    // the idea + output rules
    expect(sys).toContain('First meeting on a rainy night, she is suspicious of me.');
    expect(sys).toContain('Output ONLY the greeting message text');
    expect(messages[1].content).toContain('Write the greeting message for Liana Moreau now');
  });

  it('leaves the slot being rewritten out of the example openings', () => {
    const c = char();
    expect(otherOpenings(c, 'first')).toEqual(['*Morning.* "You again, {{user}}?"', 'Rain scene: "Take an umbrella."']);
    expect(otherOpenings(c, 0)).toEqual(['*Liana looks up from the mortar.* "We are closed."', 'Rain scene: "Take an umbrella."']);
    expect(otherOpenings(c, 'new')).toHaveLength(3);
    const sys = buildGreetingPrompt({ char: c, userName: 'Jack', idea: '', target: 'first' }).messages[0].content;
    expect(sys).not.toContain('*Liana looks up from the mortar.*');
    expect(sys).toContain('"You again, Jack?"');
  });

  it('falls back to "invent something" when no idea is given and clamps the word range', () => {
    const { messages, maxWords } = buildGreetingPrompt({ char: char(), userName: 'Jack', idea: '   ', target: 'new', maxWords: 99999 });
    expect(maxWords).toBe(1200);
    expect(messages[0].content).toContain('No specific wish');
    expect(messages[0].content).toContain('about 600–1200 words');
  });
});

describe('generateGreeting', () => {
  it('sends one non-streaming request to the active connection and returns the cleaned text', async () => {
    const calls: { url: string; body: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: any) => {
        calls.push({ url, body: JSON.parse(init.body) });
        return new Response(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content: '```\n*Rain taps the glass.* "You came prepared this time."\n```' }, finish_reason: 'stop' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    const text = await generateGreeting(settings, { char: char(), userName: 'Jack', idea: 'rainy night', target: 'new' });
    expect(text).toBe('*Rain taps the glass.* "You came prepared this time."');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const b = calls[0].body;
    expect(b.stream).toBe(false);
    expect(b.model).toBe('test/model');
    expect(b.temperature).toBe(0.95);
    expect(b.messages[0].role).toBe('system');
    expect(b.messages[0].content).toContain('rainy night');
    expect(b.messages[1].role).toBe('user');
    expect(b.max_tokens).toBeGreaterThanOrEqual(1500);
    // default settings: reasoning Auto → no reasoning object on the wire
    expect(b.reasoning).toBeUndefined();
  });

  it('follows the reasoning settings (effort or thinking budget) and widens the token allowance', async () => {
    const calls: any[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: any) => {
        calls.push(JSON.parse(init.body));
        return new Response(
          JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'A greeting.' }, finish_reason: 'stop' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    await generateGreeting({ ...settings, reasoningEffort: 'high' }, { char: char(), userName: 'Jack', idea: 'x', target: 'new', maxWords: 600 });
    expect(calls[0].reasoning).toEqual({ effort: 'high' });
    expect(calls[0].max_tokens).toBe(2400 + 3600);

    await generateGreeting(
      { ...settings, reasoningEffort: 'high', thinkingBudget: 2000 },
      { char: char(), userName: 'Jack', idea: 'x', target: 'new', maxWords: 600 },
    );
    // budget wins over effort on the wire, and it is added to the base allowance
    expect(calls[1].reasoning).toEqual({ max_tokens: 2000 });
    expect(calls[1].max_tokens).toBe(2400 + 2000);

    await generateGreeting({ ...settings, reasoningEffort: 'off', thinkingBudget: 0 }, { char: char(), userName: 'Jack', idea: 'x', target: 'new', maxWords: 600 });
    expect(calls[2].reasoning).toEqual({ effort: 'none' });
    expect(calls[2].max_tokens).toBe(2400);
  });

  it('routes the request through the greeting task route (own connection and/or model)', async () => {
    const calls: { url: string; body: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: any) => {
        calls.push({ url, body: JSON.parse(init.body) });
        return new Response(
          JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Cheap greeting.' }, finish_reason: 'stop' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    const routed: Settings = {
      ...settings,
      connections: [
        ...settings.connections,
        { id: 'cheap', name: 'Cheap', provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'small/one' },
      ],
      taskRoutes: { summarize: { connectionId: null, model: '' }, greeting: { connectionId: 'cheap', model: 'cheap/model' } },
    };
    await generateGreeting(routed, { char: char(), userName: 'Jack', idea: '', target: 'new' });
    expect(calls[0].url).toBe('http://127.0.0.1:11434/v1/chat/completions');
    expect(calls[0].body.model).toBe('cheap/model');
    expect(calls[0].body.reasoning).toBeUndefined(); // custom endpoints never receive reasoning

    // route pointing at a deleted connection falls back to the chat connection
    await generateGreeting(
      { ...routed, taskRoutes: { summarize: routed.taskRoutes.summarize, greeting: { connectionId: 'gone', model: '' } } },
      { char: char(), userName: 'Jack', idea: '', target: 'new' },
    );
    expect(calls[1].url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(calls[1].body.model).toBe('test/model');
  });

  it('rejects an empty answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '   ' }, finish_reason: 'stop' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    await expect(generateGreeting(settings, { char: char(), userName: 'Jack', idea: '', target: 'first' })).rejects.toThrow(
      /empty greeting/i,
    );
  });
});

describe('greetingMaxTokens', () => {
  it('grows the allowance with reasoning effort and thinking budget, capped', () => {
    expect(greetingMaxTokens({ reasoningEffort: 'auto', thinkingBudget: 0 }, 600)).toBe(2400 + 1200);
    expect(greetingMaxTokens({ reasoningEffort: 'off', thinkingBudget: 0 }, 600)).toBe(2400);
    expect(greetingMaxTokens({ reasoningEffort: 'minimal', thinkingBudget: 0 }, 600)).toBe(2400 + 800);
    expect(greetingMaxTokens({ reasoningEffort: 'low', thinkingBudget: 0 }, 600)).toBe(2400 + 1400);
    expect(greetingMaxTokens({ reasoningEffort: 'high', thinkingBudget: 0 }, 600)).toBe(2400 + 3600);
    expect(greetingMaxTokens({ reasoningEffort: 'high', thinkingBudget: 5000 }, 600)).toBe(2400 + 5000);
    expect(greetingMaxTokens({ reasoningEffort: 'high', thinkingBudget: 99000 }, 600)).toBe(16000);
    expect(greetingMaxTokens({ reasoningEffort: 'auto', thinkingBudget: 0 }, 1200)).toBe(3000 + 1200);
  });
});

describe('greeting prompt — original openings as examples, first message as canon', () => {
  it('skips AI-written openings as style examples and treats the author’s first message as established canon', () => {
    const c = char({
      alternateGreetings: ['*Morning.* "You again, {{user}}?"', '*AI made this.* "Hello there."'],
      aiOpenings: ['*AI made this.* "Hello there."'],
    });
    const sys = buildGreetingPrompt({ char: c, userName: 'Jack', idea: 'Three weeks later, heavy rain.', target: 'new', maxWords: 600 }).messages[0].content;
    // examples: the original openings only — the AI-written one is not quoted as a style example
    expect(sys).toContain('You again, Jack?');
    expect(sys).not.toContain('*AI made this.*');
    expect(sys).toContain('EXISTING ORIGINAL OPENINGS');
    // canon: the first message, with instructions to stay consistent (incl. "later" openings)
    expect(sys).toContain('ESTABLISHED CANON');
    expect(sys).toContain('*Liana looks up from the mortar.* "We are closed."');
    expect(sys).toContain('Three weeks later, heavy rain.');
    expect(sys).toContain('must stay consistent with this canon');
    expect(sys).toContain('the canon events have already happened and time has passed since');
  });

  it('has no canon section when the first message is being rewritten or was AI-written', () => {
    const sysFirst = buildGreetingPrompt({ char: char(), userName: 'Jack', idea: '', target: 'first' }).messages[0].content;
    expect(sysFirst).not.toContain('ESTABLISHED CANON —');
    const aiFirst = char({ aiOpenings: [char().firstMes] });
    const sysAi = buildGreetingPrompt({ char: aiFirst, userName: 'Jack', idea: '', target: 'new' }).messages[0].content;
    expect(sysAi).not.toContain('ESTABLISHED CANON —');
    // the AI-written first message is not used as a style example either; the author’s alternates are
    expect(sysAi).toContain('EXISTING ORIGINAL OPENINGS');
    expect(sysAi).not.toContain('*Liana looks up from the mortar.*');
  });

  it('falls back to all openings as a loose guide when every opening is AI-written', () => {
    const c = char({ firstMes: 'AI first text', alternateGreetings: ['AI alt text'], aiOpenings: ['AI first text', 'AI alt text'] });
    const sys = buildGreetingPrompt({ char: c, userName: 'Jack', idea: '', target: 'new' }).messages[0].content;
    expect(sys).toContain('AI first text');
    expect(sys).toContain('AI alt text');
    expect(sys).toContain('written by an AI helper');
  });

  it('originalOpenings / canonOpening helpers', () => {
    const c = char({ alternateGreetings: ['orig alt', 'ai alt'], aiOpenings: ['ai alt'] });
    expect(originalOpenings(c, 'new')).toEqual(['*Liana looks up from the mortar.* "We are closed."', 'orig alt']);
    expect(originalOpenings(c, 'first')).toEqual(['orig alt']);
    expect(canonOpening(c, 'new')).toContain('Liana looks up');
    expect(canonOpening(c, 'first')).toBeNull();
    expect(canonOpening(c, 0)).toContain('Liana looks up');
  });
});
