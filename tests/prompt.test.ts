import { describe, expect, it } from 'vitest';
import { buildPrompt } from '../src/lib/prompt';
import { DEFAULT_SETTINGS, builtinPresets, getPreset } from '../src/lib/presets';
import { blankCharacter } from '../src/lib/card';
import type { Character, LoreEntry, Preset, RuleBlock, Settings } from '../src/types';

function settingsWith(over: Partial<Settings> = {}): Settings {
  return {
    ...DEFAULT_SETTINGS,
    userName: 'Hakai',
    generation: { ...DEFAULT_SETTINGS.generation, maxTokens: 400 },
    // structural tests below pin the exact message list — the voice-balance rules are covered in their own describe
    dialogueShare: 0,
    presets: builtinPresets(),
    ...over,
  };
}

const lore = (over: Partial<LoreEntry>): LoreEntry => ({
  id: `lore-${Math.random().toString(36).slice(2)}`,
  name: 'Entry',
  keys: [],
  secondaryKeys: [],
  content: '',
  enabled: true,
  constant: false,
  selective: false,
  caseSensitive: false,
  insertionOrder: 0,
  position: 'before',
  depth: 4,
  role: 'system',
  ...over,
});

function makeChar(over: Partial<Character> = {}): Character {
  return {
    ...blankCharacter(),
    name: 'Mirelle',
    description: 'Keeper of {{char}}’s drowned library, wary of {{user}}.',
    personality: 'Dry and precise.',
    scenario: 'Rain over {{char}}’s tower; {{user}} has just climbed the stairs.',
    firstMes: '*She opens the door.* “{{user}}? You’re early.”',
    mesExample: '<START>\n{{user}}: Hello.\n{{char}}: *She steps aside.* “Wipe your boots.”',
    tags: ['test'],
    ...over,
  };
}

const baseHistory = [
  { role: 'assistant' as const, content: '*She opens the door.* “Hakai? You’re early.”' },
  { role: 'user' as const, content: 'I lift the lantern and step inside.' },
];

const noLen = (msgs: { role: string; content: string }[]) => msgs.filter((m) => !m.content.startsWith('[Length check]'));

describe('buildPrompt — core assembly', () => {
  it('places system prompt, card definition, persona and history in order', () => {
    const settings = settingsWith({ userDescription: 'A tired cartographer.' });
    const preset = getPreset(settings);
    const char = makeChar();
    const built = buildPrompt({ char, history: baseHistory, settings, preset });

    expect(built.messages[0].role).toBe('system');
    const system = built.messages[0].content;
    expect(system).toContain('collaborative work of interactive fiction with Hakai');
    expect(system).toContain("Mirelle's description: Keeper of Mirelle’s drowned library, wary of Hakai.");
    expect(system).toContain("Mirelle's personality: Dry and precise.");
    expect(system).toContain('Scenario: Rain over Mirelle’s tower; Hakai has just climbed the stairs.');
    expect(system).toContain("Hakai's persona: A tired cartographer.");
    expect(system).toContain('<START>\nHakai: Hello.\nMirelle: *She steps aside.* “Wipe your boots.”');
    expect(system).not.toContain('{{user}}');
    expect(system).not.toContain('{{char}}');

    // History follows, macros substituted.
    expect(noLen(built.messages).slice(1)).toEqual([
      { role: 'assistant', content: '*She opens the door.* “Hakai? You’re early.”' },
      { role: 'user', content: 'I lift the lantern and step inside.' },
    ]);
    expect(built.stats.dropped).toBe(0);
    expect(built.stats.historyKept).toBe(2);
  });

  it('omits example dialogue when the preset disables it', () => {
    const settings = settingsWith();
    const preset: Preset = { ...getPreset(settings), includeExamples: false };
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset });
    expect(built.messages[0].content).not.toContain('<START>');
  });

  it('appends the card system prompt right after the preset prompt', () => {
    const settings = settingsWith();
    const preset = getPreset(settings);
    const built = buildPrompt({
      char: makeChar({ systemPrompt: 'CARD-SYSTEM' }),
      history: baseHistory,
      settings,
      preset,
    });
    const system = built.messages[0].content;
    expect(system.indexOf('collaborative work of interactive fiction')).toBeLessThan(system.indexOf('CARD-SYSTEM'));
    expect(system.indexOf('CARD-SYSTEM')).toBeLessThan(system.indexOf("Mirelle's description:"));
  });
});

describe('buildPrompt — world info', () => {
  const book = (entries: LoreEntry[], over: Partial<Character['lorebook']> = {}) => ({
    lorebook: { name: 'Book', entries, scanDepth: 4, tokenBudget: 0, recursive: false, ...over },
  });

  it('activates keyword, constant and ordered before/after entries', () => {
    const settings = settingsWith();
    const preset = getPreset(settings);
    const char = makeChar(
      book([
        lore({ name: 'Constant', constant: true, content: 'CONSTANT-LORE', insertionOrder: 0 }),
        lore({ name: 'Before', keys: ['lantern'], content: 'BEFORE-LORE', insertionOrder: 1, position: 'before' }),
        lore({ name: 'After', keys: ['lantern'], content: 'AFTER-LORE', insertionOrder: 2, position: 'after' }),
        lore({ name: 'Never', keys: ['dragon'], content: 'NEVER-LORE', insertionOrder: 3 }),
        lore({ name: 'Off', keys: ['lantern'], content: 'OFF-LORE', enabled: false }),
      ]),
    );
    const built = buildPrompt({ char, history: baseHistory, settings, preset });
    const system = built.messages[0].content;

    expect(system).toContain('CONSTANT-LORE');
    expect(system).toContain('BEFORE-LORE');
    expect(system).toContain('AFTER-LORE');
    expect(system).not.toContain('NEVER-LORE');
    expect(system).not.toContain('OFF-LORE');

    const iConst = system.indexOf('CONSTANT-LORE');
    const iBefore = system.indexOf('BEFORE-LORE');
    const iDesc = system.indexOf("Mirelle's description:");
    const iAfter = system.indexOf('AFTER-LORE');
    const iExamples = system.indexOf('<START>');
    expect(iConst).toBeLessThan(iBefore);
    expect(iBefore).toBeLessThan(iDesc);
    expect(iDesc).toBeLessThan(iAfter);
    expect(iAfter).toBeLessThan(iExamples);
    expect(built.stats.loreMatched).toEqual(expect.arrayContaining(['Constant', 'Before', 'After']));
    expect(built.stats.loreMatched).not.toContain('Off');
  });

  it('requires the secondary keyword when selective', () => {
    const settings = settingsWith();
    const preset = getPreset(settings);
    const entry = lore({
      name: 'Selective',
      keys: ['lantern'],
      secondaryKeys: ['night'],
      selective: true,
      content: 'SELECTIVE-LORE',
    });
    const char = makeChar(book([entry]));
    const withoutNight = buildPrompt({ char, history: baseHistory, settings, preset });
    expect(withoutNight.messages[0].content).not.toContain('SELECTIVE-LORE');

    const withNight = buildPrompt({
      char,
      history: [...baseHistory, { role: 'user', content: 'It is night outside.' }],
      settings,
      preset,
    });
    expect(withNight.messages[0].content).toContain('SELECTIVE-LORE');
  });

  it('respects case sensitivity', () => {
    const settings = settingsWith();
    const preset = getPreset(settings);
    const char = makeChar(
      book([lore({ name: 'Case', keys: ['Lantern'], caseSensitive: true, content: 'CASE-LORE' })]),
    );
    const built = buildPrompt({ char, history: baseHistory, settings, preset });
    expect(built.messages[0].content).not.toContain('CASE-LORE');
  });

  it('injects depth entries at the right position and role', () => {
    const settings = settingsWith();
    const preset = getPreset(settings);
    const char = makeChar(
      book([
        lore({
          name: 'Tell',
          keys: ['lantern'],
          position: 'depth',
          depth: 1,
          role: 'user',
          content: 'DEPTH-LORE',
          insertionOrder: 5,
        }),
      ]),
    );
    const built = buildPrompt({ char, history: baseHistory, settings, preset });
    // system + 2 history messages, depth 1 → before the last message
    const msgs = noLen(built.messages);
    expect(msgs).toHaveLength(4);
    expect(msgs[2]).toEqual({ role: 'user', content: 'DEPTH-LORE' });
    expect(msgs[3].content).toContain('I lift the lantern');
    expect(built.stats.injections).toBe(2); // + [Length check]
  });

  it('recursive scanning unlocks chained entries', () => {
    const settings = settingsWith();
    const preset = getPreset(settings);
    const entries = [
      lore({ name: 'A', keys: ['lantern'], content: 'A-LORE mentions the bell.', insertionOrder: 1 }),
      lore({ name: 'B', keys: ['bell'], content: 'B-LORE', insertionOrder: 2 }),
    ];
    const flat = buildPrompt({ char: makeChar(book(entries)), history: baseHistory, settings, preset });
    expect(flat.messages[0].content).toContain('A-LORE');
    expect(flat.messages[0].content).not.toContain('B-LORE');

    const recursive = buildPrompt({
      char: makeChar(book(entries, { recursive: true })),
      history: baseHistory,
      settings,
      preset,
    });
    expect(recursive.messages[0].content).toContain('B-LORE');
  });

  it('skips lorebook scanning when the preset turns it off', () => {
    const settings = settingsWith();
    const preset: Preset = { ...getPreset(settings), lorebook: false };
    const char = makeChar(book([lore({ name: 'Constant', constant: true, content: 'CONSTANT-LORE' })]));
    const built = buildPrompt({ char, history: baseHistory, settings, preset });
    expect(built.messages[0].content).not.toContain('CONSTANT-LORE');
  });
});

describe('buildPrompt — depth injections', () => {
  it('places the jailbreak and post-history instructions at the very end', () => {
    const settings = settingsWith();
    const base = getPreset(settings);
    const preset: Preset = {
      ...base,
      jailbreak: { enabled: true, content: 'JAILBREAK for {{char}}' },
    };
    const char = makeChar({ postHistoryInstructions: 'POST-HISTORY' });
    const built = buildPrompt({ char, history: baseHistory, settings, preset });
    const msgs = noLen(built.messages);
    // depth 0 = after the last message; post-history instructions come after the jailbreak (SillyTavern order)
    expect(msgs[msgs.length - 1]).toEqual({ role: 'system', content: 'POST-HISTORY' });
    expect(msgs[msgs.length - 2]).toEqual({ role: 'system', content: 'JAILBREAK for Mirelle' });
    expect(msgs[msgs.length - 3].content).toContain('I lift the lantern');
  });

  it('injects the card depth prompt and the author’s note at their depths', () => {
    const settings = settingsWith();
    const base = getPreset(settings);
    const preset: Preset = {
      ...base,
      authorNote: { enabled: true, content: 'NOTE for {{user}}', depth: 2, role: 'system', interval: 1 },
    };
    const char = makeChar({ depthPrompt: { prompt: 'CARD-DEPTH', depth: 1, role: 'system' } });
    const built = buildPrompt({ char, history: baseHistory, settings, preset });
    const msgs = noLen(built.messages);
    // base = [system, assistant greeting, user] (len 3). NOTE at depth 2 → index 1; CARD-DEPTH at depth 1 → index 2.
    expect(msgs.map((m) => m.role)).toEqual(['system', 'system', 'assistant', 'system', 'user']);
    expect(msgs[1]).toEqual({ role: 'system', content: 'NOTE for Hakai' });
    expect(msgs[3]).toEqual({ role: 'system', content: 'CARD-DEPTH' });
    expect(msgs[2].content).toContain('She opens the door');
  });

  it('honours the author’s note interval', () => {
    const settings = settingsWith();
    const base = getPreset(settings);
    const preset: Preset = {
      ...base,
      authorNote: { enabled: true, content: 'NOTE', depth: 0, role: 'system', interval: 3 },
    };
    const char = makeChar();
    const oneTurn = buildPrompt({ char, history: baseHistory, settings, preset });
    expect(oneTurn.messages.some((m) => m.content === 'NOTE')).toBe(false);

    const twoTurns = buildPrompt({
      char,
      history: [...baseHistory, { role: 'assistant', content: 'a' }, { role: 'user', content: 'b' }],
      settings,
      preset,
    });
    expect(twoTurns.messages.some((m) => m.content === 'NOTE')).toBe(false);

    const threeTurns = buildPrompt({
      char,
      history: [...baseHistory, { role: 'assistant', content: 'a' }, { role: 'user', content: 'b' }, { role: 'assistant', content: 'c' },
        { role: 'user', content: 'd' }],
      settings,
      preset,
    });
    expect(threeTurns.messages[threeTurns.messages.length - 1]).toEqual({ role: 'system', content: 'NOTE' });
  });

  it('adds tailSystem at depth 0 before the jailbreak', () => {
    const settings = settingsWith();
    const base = getPreset(settings);
    const preset: Preset = { ...base, jailbreak: { enabled: true, content: 'JAIL' } };
    const built = buildPrompt({
      char: makeChar(),
      history: baseHistory,
      settings,
      preset,
      tailSystem: 'KEEP GOING',
    });
    const msgs = built.messages;
    expect(msgs[msgs.length - 2]).toEqual({ role: 'system', content: 'KEEP GOING' });
    expect(msgs[msgs.length - 1]).toEqual({ role: 'system', content: 'JAIL' });
  });
});

describe('buildPrompt — token budget', () => {
  it('drops the oldest history first and keeps the latest message', () => {
    const settings = settingsWith({ contextTokens: 1800, generation: { ...DEFAULT_SETTINGS.generation, maxTokens: 200 } });
    const preset = getPreset(settings);
    const history = [
      { role: 'assistant' as const, content: 'OLD-GREETING ' + 'lorem ipsum '.repeat(120) },
      { role: 'user' as const, content: 'OLD-USER ' + 'dolor sit '.repeat(120) },
      { role: 'assistant' as const, content: 'MID-REPLY ' + 'amet consectetur '.repeat(80) },
      { role: 'user' as const, content: 'LATEST-MESSAGE' },
    ];
    const built = buildPrompt({ char: makeChar(), history, settings, preset });
    expect(built.stats.dropped).toBeGreaterThan(0);
    expect(built.stats.historyKept).toBeLessThan(4);
    const tail = noLen(built.messages).at(-1)!;
    expect(tail.content).toBe('LATEST-MESSAGE');
    expect(built.messages.some((m) => m.content.startsWith('OLD-GREETING'))).toBe(false);
    expect(built.stats.promptTokens).toBeLessThanOrEqual(built.stats.budget + 40);
  });

  it('treats contextTokens = 0 as unlimited', () => {
    const settings = settingsWith({ contextTokens: 0 });
    const preset = getPreset(settings);
    const history = [{ role: 'user' as const, content: 'hi '.repeat(4000) }];
    const built = buildPrompt({ char: makeChar(), history, settings, preset });
    expect(built.stats.dropped).toBe(0);
    expect(built.stats.budget).toBe(0);
  });
});

describe('presets', () => {
  it('ships five working built-in presets with distinct rules', () => {
    const presets = builtinPresets();
    expect(presets.map((p) => p.id)).toEqual(['immersive', 'unfiltered', 'narrative', 'gamemaster', 'minimal']);
    const narrative = presets.find((p) => p.id === 'narrative')!;
    expect(narrative.blocks.find((b) => b.id === 'asterisk-format')?.enabled).toBe(true);
    expect(narrative.blocks.find((b) => b.id === 'rp-scope')?.enabled).toBe(true);
    const unfiltered = presets.find((p) => p.id === 'unfiltered')!;
    expect(unfiltered.blocks.find((b) => b.id === 'explicit')?.enabled).toBe(true);
    expect(unfiltered.jailbreak.enabled).toBe(true);
    const gm = presets.find((p) => p.id === 'gamemaster')!;
    expect(gm.blocks.find((b) => b.id === 'gamemaster')?.enabled).toBe(true);
    const minimal = presets.find((p) => p.id === 'minimal')!;
    expect(minimal.blocks.every((b) => !b.enabled)).toBe(true);

    const settings = settingsWith();
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset: unfiltered });
    expect(built.messages[0].content).toContain('[Intimacy]');
    expect(built.messages[built.messages.length - 1].role).toBe('system');
  });
});

describe('buildPrompt — length rule (max words)', () => {
  it('injects the default 600-word cap into the system prompt', () => {
    const settings = settingsWith();
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset: getPreset(settings) });
    expect(built.system).toContain("Length: keep Mirelle's reply to at most 600 words");
    expect(built.system).toContain('invites Hakai to respond');
    expect(built.system).not.toContain('{{user}}');
  });

  it('honours a custom value and clamps anything below 300', () => {
    const custom = settingsWith({ maxWords: 350 });
    const a = buildPrompt({ char: makeChar(), history: baseHistory, settings: custom, preset: getPreset(custom) });
    expect(a.system).toContain('at most 350 words');

    const low = settingsWith({ maxWords: 50 });
    const b = buildPrompt({ char: makeChar(), history: baseHistory, settings: low, preset: getPreset(low) });
    expect(b.system).toContain('at most 300 words');
  });

  it('lands before extra system instructions', () => {
    const settings = settingsWith({ maxWords: 700 });
    const built = buildPrompt({
      char: makeChar(),
      history: baseHistory,
      settings,
      preset: getPreset(settings),
      extraSystem: 'EXTRA-MARKER',
    });
    const lengthAt = built.system.indexOf('at most 700 words');
    const extraAt = built.system.indexOf('EXTRA-MARKER');
    expect(lengthAt).toBeGreaterThan(-1);
    expect(extraAt).toBeGreaterThan(lengthAt);
  });
});

describe('buildPrompt — length rule (min words)', () => {
  it('is off by default (the plain max rule is used)', () => {
    const settings = settingsWith();
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset: getPreset(settings) });
    expect(built.system).toContain("Length: keep Mirelle's reply to at most 600 words");
    expect(built.system).not.toContain("Length: keep Mirelle's reply between");
    // strict: hard limit wording + a final reminder right after the newest message
    expect(built.system).toContain('HARD LIMIT');
    const last = built.messages[built.messages.length - 1];
    expect(last.role).toBe('system');
    expect(last.content).toContain('[Length check]');
    expect(last.content).toContain('MUST NOT exceed 600 words');
  });

  it('turns the rule into an explicit floor when minWords is set', () => {
    const settings = settingsWith({ maxWords: 600, minWords: 300 });
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset: getPreset(settings) });
    expect(built.system).toContain("Length: keep Mirelle's reply between 300 and at most 600 words");
    expect(built.system).toContain('at least 300, never more than 600');
    expect(built.system).not.toContain('{{user}}');
    const last = built.messages[built.messages.length - 1];
    expect(last.content).toContain('[Length check]');
    expect(last.content).toContain('300–600 words');
    expect(last.content).toContain('at least 300, no more than 600');
  });

  it('clamps the floor: at least 50, and never above max minus 50', () => {
    const tiny = settingsWith({ maxWords: 600, minWords: 10 });
    const a = buildPrompt({ char: makeChar(), history: baseHistory, settings: tiny, preset: getPreset(tiny) });
    expect(a.system).toContain('between 50 and at most 600 words');

    const high = settingsWith({ maxWords: 600, minWords: 900 });
    const b = buildPrompt({ char: makeChar(), history: baseHistory, settings: high, preset: getPreset(high) });
    expect(b.system).toContain('between 550 and at most 600 words');
  });
});

describe('buildPrompt — prompt blocks (role, placement, order)', () => {
  const block = (over: Partial<RuleBlock>): RuleBlock => ({
    id: `b-${Math.random().toString(36).slice(2)}`,
    label: 'Block',
    content: 'X',
    enabled: true,
    role: 'system',
    mode: 'main',
    depth: 0,
    ...over,
  });
  const presetWithBlocks = (blocks: RuleBlock[]): Preset => ({ ...getPreset(settingsWith()), blocks });

  it('keeps system blocks inside the system message, in list order', () => {
    const preset = presetWithBlocks([block({ content: 'FIRST-RULE' }), block({ content: 'SECOND-RULE' })]);
    const settings = settingsWith();
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset });
    const sys = built.messages[0].content;
    expect(sys.indexOf('FIRST-RULE')).toBeGreaterThan(-1);
    expect(sys.indexOf('SECOND-RULE')).toBeGreaterThan(sys.indexOf('FIRST-RULE'));
    expect(built.messages.filter((m) => m.content === 'FIRST-RULE')).toHaveLength(0);
  });

  it('turns main-mode user / assistant blocks into their own messages before the history', () => {
    const preset = presetWithBlocks([
      block({ role: 'user', content: 'USER-NOTE for {{user}}' }),
      block({ role: 'assistant', content: 'AI-NOTE for {{char}}' }),
      block({ role: 'system', content: 'SYS-NOTE' }),
    ]);
    const settings = settingsWith();
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset });
    expect(built.messages[0].role).toBe('system');
    expect(built.messages[0].content).toContain('SYS-NOTE');
    expect(built.messages[1]).toEqual({ role: 'user', content: 'USER-NOTE for Hakai' });
    expect(built.messages[2]).toEqual({ role: 'assistant', content: 'AI-NOTE for Mirelle' });
    expect(built.messages[3].content).toContain('She opens the door');
    expect(built.messages[4].content).toContain('I lift the lantern');
  });

  it('injects chat-mode blocks at their depth with their role', () => {
    const preset = presetWithBlocks([
      block({ mode: 'chat', role: 'assistant', depth: 1, content: 'AI-AT-DEPTH-1' }),
      block({ mode: 'chat', role: 'user', depth: 0, content: 'USER-AT-DEPTH-0' }),
    ]);
    const settings = settingsWith();
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset });
    const msgs = noLen(built.messages);
    expect(msgs[msgs.length - 1]).toEqual({ role: 'user', content: 'USER-AT-DEPTH-0' });
    expect(msgs[msgs.length - 2].content).toContain('I lift the lantern');
    expect(msgs[msgs.length - 3]).toEqual({ role: 'assistant', content: 'AI-AT-DEPTH-1' });
  });

  it('skips disabled blocks and empty content', () => {
    const preset = presetWithBlocks([
      block({ content: 'OFF-RULE', enabled: false }),
      block({ content: '   ' }),
      block({ mode: 'chat', content: 'CHAT-OFF', enabled: false }),
    ]);
    const settings = settingsWith();
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset });
    const all = built.messages.map((m) => m.content).join('\n');
    expect(all).not.toContain('OFF-RULE');
    expect(all).not.toContain('CHAT-OFF');
    expect(noLen(built.messages)).toHaveLength(3); // system + 2 history messages
  });

  it('treats legacy blocks without role / mode / depth as system prompt blocks', () => {
    const legacy = { id: 'x', label: 'Legacy', content: 'LEGACY-RULE', enabled: true } as unknown as RuleBlock;
    const preset = presetWithBlocks([legacy]);
    const settings = settingsWith();
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset });
    expect(built.messages[0].content).toContain('LEGACY-RULE');
    expect(built.messages.filter((m) => m.content.includes('LEGACY-RULE'))).toHaveLength(1);
  });
});

describe('buildPrompt — recap injection (Summarize extension)', () => {
  it('sits right before the oldest kept message, after the system prompt', () => {
    const settings = settingsWith();
    const preset = getPreset(settings);
    const history = [
      { role: 'assistant' as const, content: 'NEWER-REPLY' },
      { role: 'user' as const, content: 'NEWEST-ASK' },
    ];
    const built = buildPrompt({ char: makeChar(), history, settings, preset, summary: { text: 'The recap of older events.' } });
    const msgs = noLen(built.messages);
    expect(msgs[0].role).toBe('system');
    expect(msgs[1].role).toBe('system');
    expect(msgs[1].content).toContain('[Recap of the story so far');
    expect(msgs[1].content).toContain('The recap of older events.');
    expect(msgs[2]).toEqual({ role: 'assistant', content: 'NEWER-REPLY' });
    expect(msgs[3]).toEqual({ role: 'user', content: 'NEWEST-ASK' });
    expect(built.stats.injections).toBe(2); // + [Length check]
  });

  it('adds nothing when the extension passes no recap', () => {
    const settings = settingsWith();
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset: getPreset(settings) });
    expect(built.messages.some((m) => m.content.includes('[Recap of the story so far'))).toBe(false);
  });

  it('goes after the system prompt and the User/AI blocks, before the kept history', () => {
    const settings = settingsWith();
    const base = getPreset(settings);
    const preset = {
      ...base,
      blocks: [
        { id: 'pre', label: 'Pre', content: 'PLAYER-NOTE', enabled: true, role: 'user' as const, mode: 'main' as const, depth: 0 },
      ],
    };
    const built = buildPrompt({
      char: makeChar(),
      history: [{ role: 'user' as const, content: 'LAST-ASK' }],
      settings,
      preset,
      summary: { text: 'RECAP-BODY' },
    });
    const msgs = built.messages;
    expect(msgs[0].role).toBe('system');
    expect(msgs[1]).toEqual({ role: 'user', content: 'PLAYER-NOTE' });
    expect(msgs[2].role).toBe('system');
    expect(msgs[2].content).toContain('RECAP-BODY');
    expect(msgs[3]).toEqual({ role: 'user', content: 'LAST-ASK' });
  });
});


describe('buildPrompt — dialogue share (voice balance)', () => {
  it('adds a strict voice-balance rule to the system prompt with the configured share', () => {
    const settings = settingsWith({ dialogueShare: 50 });
    const built = buildPrompt({ char: makeChar(), history: baseHistory, settings, preset: getPreset(settings) });
    expect(built.system).toContain("Voice balance (strict): at least 50% of this reply's words must be Mirelle speaking out loud in double quotes");
    expect(built.system).not.toContain('{{char}}');
    const custom = settingsWith({ dialogueShare: 65 });
    const b65 = buildPrompt({ char: makeChar(), history: baseHistory, settings: custom, preset: getPreset(custom) });
    expect(b65.system).toContain('at least 65% of this reply');
    expect(b65.messages.some((m) => m.role === 'system' && m.content.includes('about 65% of the reply'))).toBe(true);
  });

  it('adds a final [Voice check] system message at depth 0, before tailSystem and the jailbreak', () => {
    const settings = settingsWith({ dialogueShare: 50 });
    const preset: Preset = { ...getPreset(settings), jailbreak: { enabled: true, content: 'JAIL' } };
    const built = buildPrompt({
      char: makeChar(),
      history: baseHistory,
      settings,
      preset,
      tailSystem: 'KEEP GOING',
    });
    const msgs = built.messages;
    // order of the final depth-0 notes: voice check → length check → tailSystem → jailbreak
    expect(msgs[msgs.length - 4].content).toMatch(/^\[Voice check\] Before you finish: count Mirelle's spoken lines/);
    expect(msgs[msgs.length - 4].content).toContain('at least two separate lines in double quotes');
    expect(msgs[msgs.length - 3].content).toMatch(/^\[Length check\]/);
    expect(msgs[msgs.length - 2]).toEqual({ role: 'system', content: 'KEEP GOING' });
    expect(msgs[msgs.length - 1]).toEqual({ role: 'system', content: 'JAIL' });
  });

  it('drops both rules when the share is 0 or voice is disabled (impersonate)', () => {
    const off = settingsWith({ dialogueShare: 0 });
    const builtOff = buildPrompt({ char: makeChar(), history: baseHistory, settings: off, preset: getPreset(off) });
    expect(builtOff.system).not.toContain("of this reply's words must be");
    expect(builtOff.messages.some((m) => m.content.includes('[Voice check]'))).toBe(false);

    const on = settingsWith({ dialogueShare: 50 });
    const builtVoiceOff = buildPrompt({
      char: makeChar(),
      history: baseHistory,
      settings: on,
      preset: getPreset(on),
      voice: false,
      tailSystem: 'IMPERSONATE',
    });
    expect(builtVoiceOff.system).not.toContain("of this reply's words must be");
    expect(builtVoiceOff.messages.some((m) => m.content.includes('[Voice check]'))).toBe(false);
    expect(builtVoiceOff.messages[builtVoiceOff.messages.length - 1].content).toBe('IMPERSONATE');
  });
});
