import { describe, expect, it } from 'vitest';
import { blankCharacter } from '../src/lib/card';
import { DEFAULT_SETTINGS } from '../src/lib/presets';
import {
  DEFAULT_THOUGHTS,
  DEFAULT_THOUGHTS_PROMPT,
  buildThoughtsMessages,
  formatThoughtsHtml,
  generateThoughts,
  clampThoughtsHistory,
  parseThoughts,
  thoughtsInputFrom,
  worldSettingForThoughts,
} from '../src/lib/thoughts';
import { DEFAULT_THOUGHTS as PRESET_DEFAULT_THOUGHTS } from '../src/lib/thoughts';

describe('thoughts extension — defaults', () => {
  it('is off by default with a 100-word cap, 5 recent messages and an editable prompt', () => {
    expect(DEFAULT_THOUGHTS.enabled).toBe(false);
    expect(DEFAULT_THOUGHTS.maxWords).toBe(100);
    expect(DEFAULT_THOUGHTS.historyMessages).toBe(5);
    expect(clampThoughtsHistory(undefined)).toBe(5);
    expect(clampThoughtsHistory(0)).toBe(5);
    expect(clampThoughtsHistory(50)).toBe(20);
    expect(clampThoughtsHistory(8)).toBe(8);
    expect(DEFAULT_THOUGHTS.prompt).toBe(DEFAULT_THOUGHTS_PROMPT);
    expect(DEFAULT_SETTINGS.extensions.thoughts).toEqual(PRESET_DEFAULT_THOUGHTS);
    expect(DEFAULT_SETTINGS.extensions.thoughts.enabled).toBe(false);
    expect(DEFAULT_SETTINGS.taskRoutes.thoughts).toEqual({ connectionId: null, model: '' });
  });

  it('the prompt asks for first-person silent thoughts and enforces the word cap', () => {
    expect(DEFAULT_THOUGHTS_PROMPT).toMatch(/First person, present tense/i);
    expect(DEFAULT_THOUGHTS_PROMPT).toMatch(/private thoughts of \{\{char\}\}/i);
    expect(DEFAULT_THOUGHTS_PROMPT).toMatch(/at most \{maxWords\} words/i);
    expect(DEFAULT_THOUGHTS_PROMPT).toMatch(/no quot/i);
    expect(DEFAULT_THOUGHTS_PROMPT).toMatch(/never write \{\{user\}\}'s thoughts/i);
  });
});

describe('thoughts extension — prompt building', () => {
  const char = {
    ...blankCharacter(),
    name: 'Daisy Mayer',
    description: 'A childhood friend, snow-damp and nervous.',
    personality: 'Warm, easily flustered, stubborn.',
    scenario: 'Trapped in a cabin during a blizzard.',
  };

  it('includes the character profile, the user persona profile, recent scene and reply', () => {
    const input = thoughtsInputFrom(
      char,
      'Jack',
      'A tired drifter with a kind smile.',
      'Jack: I think the road is gone.\nDaisy: Then we wait.',
      'Daisy hugs her coat tighter. "It is f-fine."',
      DEFAULT_THOUGHTS,
    );
    const [sys, user] = buildThoughtsMessages(input);
    expect(sys.role).toBe('system');
    expect(sys.content).toContain('Daisy Mayer');
    expect(sys.content).not.toContain('{{char}}');
    expect(sys.content).not.toContain('{{user}}');
    expect(sys.content).toContain('at most 100 words');
    expect(user.role).toBe('user');
    expect(user.content).toContain("Daisy Mayer's description: A childhood friend");
    expect(user.content).toContain("Daisy Mayer's personality: Warm, easily flustered");
    expect(user.content).toContain('Scenario: Trapped in a cabin');
    expect(user.content).toContain('User: Jack — A tired drifter with a kind smile.');
    expect(user.content).toContain('Jack: I think the road is gone.');
    expect(user.content).toContain('Daisy hugs her coat tighter.');
  });

  it('substitutes a custom maxWords into the prompt and clamps it to 15..400', () => {
    const base = { ...DEFAULT_THOUGHTS, maxWords: 60 };
    const input = thoughtsInputFrom(char, 'Jack', '', '', 'A reply.', base);
    expect(buildThoughtsMessages(input)[0].content).toContain('at most 60 words');
    expect(buildThoughtsMessages({ ...input, maxWords: 5 })[0].content).toContain('at most 15 words');
    expect(buildThoughtsMessages({ ...input, maxWords: 9999 })[0].content).toContain('at most 400 words');
  });

  it('uses a hand-edited prompt and supports the macros', () => {
    const input = thoughtsInputFrom(char, 'Jack', '', '', 'A reply.', {
      prompt: 'Write {{char}} thinking about {{user}}. Max {maxWords} words.',
      maxWords: 80,
    });
    const sys = buildThoughtsMessages(input)[0];
    expect(sys.content).toBe('Write Daisy Mayer thinking about Jack. Max 80 words.');
  });

  it('works when the user has no persona description', () => {
    const input = thoughtsInputFrom(char, 'Jack', '   ', 'scene', 'reply', DEFAULT_THOUGHTS);
    expect(buildThoughtsMessages(input)[1].content).toContain('User: Jack\n');
  });
});

describe('thoughts extension — parsing', () => {
  it('keeps a normal short answer as a single trimmed paragraph', () => {
    expect(parseThoughts('  He is staring at me.  I should say something.  ', 100)).toBe('He is staring at me. I should say something.');
  });

  it('strips fences, a leading label and wrapping quotes or asterisks', () => {
    expect(parseThoughts('```\nDaisy\'s thoughts: "Why is he looking at me like that?"\n```', 100)).toBe('Why is he looking at me like that?');
    expect(parseThoughts("**Thoughts:** *She cannot stop shivering.*", 100)).toBe('She cannot stop shivering.');
    expect(parseThoughts('“I do not trust him.”', 100)).toBe('I do not trust him.');
  });

  it('hard-caps the word count at maxWords with an ellipsis', () => {
    const long = Array.from({ length: 30 }, (_, i) => `word${i + 1}`).join(' ');
    const out = parseThoughts(long, 10);
    expect(out.split(' ')).toHaveLength(10);
    expect(out.endsWith('…')).toBe(true);
    expect(out).toBe('word1 word2 word3 word4 word5 word6 word7 word8 word9 word10…');
    // default cap is 100
    const huge = Array.from({ length: 150 }, () => 'x').join(' ');
    expect(parseThoughts(huge).split(' ')).toHaveLength(100);
  });

  it('returns an empty string for empty answers', () => {
    expect(parseThoughts('   ', 100)).toBe('');
    expect(parseThoughts('', 100)).toBe('');
  });
});

describe('thoughts extension — request', () => {
  it('runs a small non-streaming request on the thoughts route and parses the answer', async () => {
    const calls: { stream: boolean; route: unknown; maxTokens: number }[] = [];
    const fetchMock = async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      calls.push({ stream: body.stream, route: body.model, maxTokens: body.max_tokens });
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '**Thoughts:** "I cannot let him see me shiver."' }, finish_reason: 'stop' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };
    const origFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      const settings = {
        ...DEFAULT_SETTINGS,
        stream: true,
        connections: [{ ...DEFAULT_SETTINGS.connections[0], apiKey: 'test-key', model: 'chat-model' }],
        taskRoutes: { ...DEFAULT_SETTINGS.taskRoutes, thoughts: { connectionId: null, model: 'tiny-model' } },
      };
      const text = await generateThoughts(settings, {
        charName: 'Daisy',
        userName: 'Jack',
        history: 'Jack: hello',
        reply: 'Daisy looks away.',
        maxWords: 100,
        prompt: DEFAULT_THOUGHTS_PROMPT,
      });
      expect(text).toBe('I cannot let him see me shiver.');
      expect(calls).toHaveLength(1);
      expect(calls[0].stream).toBe(false);
      expect(calls[0].route).toBe('tiny-model');
      expect(calls[0].maxTokens).toBeLessThanOrEqual(1200);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('thoughts extension — minimal formatting', () => {
  it('renders *italic* and **bold** and escapes HTML', () => {
    expect(formatThoughtsHtml('**Stop it.** *He is too close.*')).toBe('<strong>Stop it.</strong> <em>He is too close.</em>');
    expect(formatThoughtsHtml('_quiet_ __loud__')).toBe('<em>quiet</em> <em>loud</em>');
    expect(formatThoughtsHtml('<b>x</b> & "y"')).toBe('&lt;b&gt;x&lt;/b&gt; &amp; "y"');
    // bold must not be eaten by the italic rule
    expect(formatThoughtsHtml('**bold** and *soft*')).toBe('<strong>bold</strong> and <em>soft</em>');
  });

  it('the prompt allows minimal markdown only', () => {
    expect(DEFAULT_THOUGHTS_PROMPT).toMatch(/minimal/i);
    expect(DEFAULT_THOUGHTS_PROMPT).toMatch(/\*italics\* or \*\*bold\*\*/);
    expect(DEFAULT_THOUGHTS_PROMPT).toMatch(/No headings, no lists, no code/i);
  });
});

describe('thoughts extension — constant world setting + powers', () => {
  const char = {
    ...blankCharacter(),
    name: 'Daisy',
    lorebook: {
      name: 'lore',
      scanDepth: 4,
      tokenBudget: 0,
      recursive: false,
      entries: [
        { id: 'l1', name: 'Const', keys: [], secondaryKeys: [], content: 'CONSTANT-LORE', enabled: true, constant: true, selective: false, caseSensitive: false, insertionOrder: 1, position: 'before' as const, depth: 4, role: 'system' as const },
        { id: 'l2', name: 'Keyed', keys: ['cabin'], secondaryKeys: [], content: 'CABIN-LORE', enabled: true, constant: false, selective: false, caseSensitive: false, insertionOrder: 2, position: 'before' as const, depth: 4, role: 'system' as const },
        { id: 'l3', name: 'Off', keys: ['cabin'], secondaryKeys: [], content: 'OFF-LORE', enabled: false, constant: true, selective: false, caseSensitive: false, insertionOrder: 3, position: 'before' as const, depth: 4, role: 'system' as const },
      ],
    },
  };
  const world = {
    id: 'w1', name: 'Frozen North', description: 'A blizzard has sealed the roads.', scanDepth: 4, tokenBudget: 0, recursive: false, createdAt: 0, updatedAt: 0,
    entries: [
      { id: 'we1', name: 'Rule', keys: [], secondaryKeys: [], content: 'No one survives a night outside.', enabled: true, constant: true, selective: false, caseSensitive: false, insertionOrder: 1, position: 'before' as const, depth: 4, role: 'system' as const },
      { id: 'we2', name: 'Town', keys: ['town'], secondaryKeys: [], content: 'The nearest town is miles away.', enabled: true, constant: false, selective: false, caseSensitive: false, insertionOrder: 2, position: 'before' as const, depth: 4, role: 'system' as const },
    ],
  };
  const settings = { worlds: [world], activeWorldIds: ['w1'] };

  it('collects active worlds and constant/matched card lore into one setting text', () => {
    const text = worldSettingForThoughts(settings, char, 'We sit in the cabin and talk about the town.');
    expect(text).toContain('Frozen North: A blizzard has sealed the roads.');
    expect(text).toContain('No one survives a night outside.');
    expect(text).toContain('The nearest town is miles away.'); // keyword fired
    expect(text).toContain('CONSTANT-LORE');
    expect(text).toContain('CABIN-LORE'); // keyword fired
    expect(text).not.toContain('OFF-LORE'); // disabled
  });

  it('skips inactive worlds and keyword entries that never fire', () => {
    const text = worldSettingForThoughts({ worlds: [world], activeWorldIds: [] }, char, 'nothing relevant');
    expect(text).not.toContain('Frozen North');
    expect(text).toContain('CONSTANT-LORE');
    expect(text).not.toContain('The nearest town is miles away.');
    expect(worldSettingForThoughts({ worlds: [], activeWorldIds: [] }, undefined, '')).toBe('');
  });

  it('includes the world setting and active powers in the thoughts request', () => {
    const input = thoughtsInputFrom(char, 'Jack', 'A drifter.', 'scene', 'reply', DEFAULT_THOUGHTS);
    const [sys, user] = buildThoughtsMessages({
      ...input,
      worldSetting: 'Frozen North: A blizzard has sealed the roads.',
      powers: '- [Passive] {{user}} is irresistible: nobody can lie to {{user}}.',
    });
    expect(sys.content).toContain('at most 100 words');
    expect(user.content).toContain('World setting (always true in this story):');
    expect(user.content).toContain('Frozen North: A blizzard has sealed the roads.');
    expect(user.content).toContain('Powers — HIGH PRIORITY rules in effect');
    expect(user.content).toContain('nobody can lie');
    // omitted when empty
    const plain = buildThoughtsMessages(input)[1].content;
    expect(plain).not.toContain('World setting');
    expect(plain).not.toContain('HIGH PRIORITY');
  });
});

describe('thoughts extension — RPG stats', () => {
  it('passes canonical RPG stats into the thoughts request when provided', () => {
    const input = thoughtsInputFrom(blankCharacter(), 'Jack', 'A drifter.', 'scene', 'reply', DEFAULT_THOUGHTS);
    const [, withStats] = buildThoughtsMessages({ ...input, stats: '- Love: 90/100 (very high — overwhelming, drives choices)' });
    expect(withStats.content).toContain('RPG stats — CANONICAL emotional state');
    expect(withStats.content).toContain('- Love: 90/100');
    const [, plain] = buildThoughtsMessages(input);
    expect(plain.content).not.toContain('RPG stats');
  });
});
