import { describe, expect, it } from 'vitest';
import { blankCharacter } from '../src/lib/card';
import { DEFAULT_SETTINGS } from '../src/lib/presets';
import {
  DEFAULT_THOUGHTS,
  DEFAULT_THOUGHTS_PROMPT,
  buildThoughtsMessages,
  generateThoughts,
  parseThoughts,
  thoughtsInputFrom,
} from '../src/lib/thoughts';
import { DEFAULT_THOUGHTS as PRESET_DEFAULT_THOUGHTS } from '../src/lib/thoughts';

describe('thoughts extension — defaults', () => {
  it('is off by default with a 100-word cap and an editable prompt', () => {
    expect(DEFAULT_THOUGHTS.enabled).toBe(false);
    expect(DEFAULT_THOUGHTS.maxWords).toBe(100);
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
