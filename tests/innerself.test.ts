import { describe, expect, it } from 'vitest';
import { blankCharacter } from '../src/lib/card';
import {
  DEFAULT_INNER_PROMPT,
  DEFAULT_INNER_SELF_CONFIG,
  LEGACY_INNER_PROMPTS,
  hasInnerMarkup,
  innerPassHasActivity,
  isLegacyInnerPrompt,
  buildInnerMessages,
  currentInner,
  defaultInnerState,
  effectiveInnerSelves,
  initInnerState,
  newInnerSelf,
  parseInnerReply,
  rollInnerAppearance,
  stateBeforeMessage,
} from '../src/lib/innerself';
import { expandInnerMarkup } from '../src/lib/markdown';
import type { Character, ChatMessage, InnerSelfDef, InnerSelfMessageData, InnerSelfState } from '../src/types';

const char = (over: Partial<Character> = {}): Character => ({ ...blankCharacter(), name: 'Mirelle', ...over });

const def = (over: Partial<InnerSelfDef> = {}): InnerSelfDef => ({
  ...newInnerSelf('Mirelle', 0, 0),
  id: 'in1',
  name: 'Vesper',
  character: 'Mirelle',
  goal: 'to be acknowledged',
  role: 'a mirror of Mirelle’s hunger',
  color: '#c084fc',
  frequency: 7,
  ...over,
});

const state = (over: Partial<InnerSelfState> = {}): InnerSelfState => ({
  mood: 'calm',
  outfit: 'grey dress',
  location: 'the mirror room',
  jealousy: 10,
  control: 0,
  goal: 'to be acknowledged',
  personality: '',
  feelings: '',
  corruption: 0,
  memories: ['she noticed the lantern'],
  ...over,
});

const msg = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'm1',
  role: 'assistant',
  content: 'Hello.',
  createdAt: 0,
  ...over,
});

describe('inner selves — definitions & defaults', () => {
  it('ships the extension off by default with take-over off and an editable prompt', () => {
    expect(DEFAULT_INNER_SELF_CONFIG.enabled).toBe(false);
    expect(DEFAULT_INNER_SELF_CONFIG.takeover).toBe(false);
    expect(DEFAULT_INNER_SELF_CONFIG.frequency).toBe('normal');
    expect(DEFAULT_INNER_SELF_CONFIG.prompt).toBe(DEFAULT_INNER_PROMPT);
    expect(DEFAULT_INNER_PROMPT).toMatch(/never has one/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/telepathically/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/jealousy/i);
  });

  it('the prompt is a rewrite pass: same reply, inner selves woven in inline with colour markup', () => {
    expect(DEFAULT_INNER_PROMPT).toMatch(/Rewrite that reply into the FINAL reply/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/real revision, not decoration/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/MAY and SHOULD change \{\{char\}\}'s words and actions/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/not an add-on/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/not only extra lines/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/between paragraphs OR inside an paragraph/i);
    expect(DEFAULT_INNER_PROMPT).toContain('{{inner:Name}}');
    expect(DEFAULT_INNER_PROMPT).toContain('{{mind}}');
    expect(DEFAULT_INNER_PROMPT).toMatch(/see and hear/i); // the character can perceive the inner self
    expect(DEFAULT_INNER_PROMPT).toMatch(/argue/i);
    // personal evolution: own feelings / goal, falling in love, corrupting the counterpart
    expect(DEFAULT_INNER_PROMPT).toMatch(/fall in love with \{\{user\}\}/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/corruption/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/at most 10 per beat/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/may evolve/i);
    // shown as many times as needed, allowed to exceed the normal word limit
    expect(DEFAULT_INNER_PROMPT).toMatch(/MANY times in one reply/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/longer than the stage-1 reply/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/past the chat's normal word limit/i);
    // inner selves start with their counterpart's personality, then drift on their own
    expect(DEFAULT_INNER_PROMPT).toMatch(/personality close to their counterpart's/i);
    expect(DEFAULT_INNER_PROMPT).toContain('"personality"');
    expect(DEFAULT_INNER_PROMPT).toMatch(/never its id/i);
  });

  it('the prompt makes inner selves interactive: they talk TO the character and the character answers', () => {
    expect(DEFAULT_INNER_PROMPT).toMatch(/HOW THEY INTERACT/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/NOT a narrator/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/detached observer/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/second person, direct address/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/two-way exchange/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/monologue from the inner self with no answer/i);
    expect(DEFAULT_INNER_PROMPT).toMatch(/\{\{mind\}\} thought back/i);
    // the old rewrite prompt counts as legacy so saved settings pick the interactive one up
    expect(LEGACY_INNER_PROMPTS.length).toBeGreaterThanOrEqual(2);
    expect(LEGACY_INNER_PROMPTS.every((p) => p.trim().length > 0)).toBe(true);
    expect(LEGACY_INNER_PROMPTS).not.toContain(DEFAULT_INNER_PROMPT);
  });

  it('recognises the older writer prompt as legacy (so saved settings upgrade)', () => {
    expect(LEGACY_INNER_PROMPTS.length).toBeGreaterThan(0);
    expect(isLegacyInnerPrompt(LEGACY_INNER_PROMPTS[0])).toBe(true);
    expect(isLegacyInnerPrompt(DEFAULT_INNER_PROMPT)).toBe(false);
    expect(isLegacyInnerPrompt('my own prompt')).toBe(false);
  });

  it('gives a card without inners one implicit default that belongs to that character', () => {
    const defs = effectiveInnerSelves(char());
    expect(defs).toHaveLength(1);
    expect(defs[0].name).toBe('Inner Mirelle');
    expect(defs[0].character).toBe('Mirelle');
    expect(defs[0].id).toContain('inner_default_');
  });

  it('uses the card’s enabled inner selves (several allowed) and ignores disabled ones', () => {
    const a = def({ id: 'a', name: 'Vesper', character: '' });
    const b = def({ id: 'b', name: 'Warden', character: 'Mirelle' });
    const off = def({ id: 'c', name: 'Off', enabled: false });
    const defs = effectiveInnerSelves(char({ inners: [a, b, off] }));
    expect(defs.map((d) => d.id)).toEqual(['a', 'b']);
    expect(defs[0].character).toBe('Mirelle'); // blank falls back to the card name
  });
});

describe('inner selves — state & rollback', () => {
  it('initial state comes from the definition and prior state is preserved', () => {
    const d = def({ appearance: 'smoke dress' });
    expect(defaultInnerState(d)).toMatchObject({ outfit: 'smoke dress', jealousy: 0, control: 0, memories: [] });
    const prior = { in1: state({ mood: 'restless', memories: ['a'] }) };
    const out = initInnerState([d], prior);
    expect(out.in1.mood).toBe('restless');
    expect(out.in1.memories).toEqual(['a']);
    out.in1.memories.push('mutated');
    expect(prior.in1.memories).toEqual(['a']); // copies, does not alias
  });

  it('state before a message is the nearest earlier snapshot (rollback on delete / regenerate)', () => {
    const data = (mood: string): InnerSelfMessageData => ({ posts: [], state: { in1: state({ mood }) } });
    const messages: ChatMessage[] = [
      msg({ id: 'm1', role: 'user', content: 'hi' }),
      msg({ id: 'm2', inner: data('first') }),
      msg({ id: 'm3', role: 'user', content: 'again' }),
      msg({ id: 'm4', inner: data('second') }),
    ];
    expect(stateBeforeMessage(messages, 4).in1.mood).toBe('second');
    expect(stateBeforeMessage(messages, 3).in1.mood).toBe('first');
    // regenerate the 2nd reply (index 3): the state before it is the first snapshot
    expect(stateBeforeMessage(messages, 3)).toEqual({ in1: state({ mood: 'first' }) });
    // nothing before the first snapshot
    expect(stateBeforeMessage(messages, 1)).toEqual({});
    // deleting the last reply rolls back to the first
    const rolled = messages.slice(0, 3);
    expect(stateBeforeMessage(rolled, 3).in1.mood).toBe('first');
  });

  it('picks the inner data of the current swipe', () => {
    const a: InnerSelfMessageData = { posts: [], state: { in1: state({ mood: 'A' }) } };
    const b: InnerSelfMessageData = { posts: [], state: { in1: state({ mood: 'B' }) } };
    const m = msg({ swipes: ['one', 'two'], swipeIndex: 1, innerSwipes: [a, b], inner: b });
    expect(currentInner(m)).toBe(b);
    expect(currentInner({ ...m, swipeIndex: 0 })).toBe(a);
    expect(currentInner({ ...m, swipeIndex: 0, innerSwipes: [a, null] })).toBe(a);
    expect(currentInner({ ...m, swipeIndex: 1, innerSwipes: [a, null] })).toBeUndefined();
    // legacy messages with only `inner`
    expect(currentInner(msg({ inner: a }))).toBe(a);
  });
});

describe('inner selves — frequency', () => {
  it('rolls appearance chances by the configured frequency', () => {
    const rnd = (v: number) => () => v;
    expect(rollInnerAppearance({ frequency: 'rare' }, rnd(0.2))).toBe(true);
    expect(rollInnerAppearance({ frequency: 'rare' }, rnd(0.4))).toBe(false);
    // normal and often run the rewrite pass on every reply
    expect(rollInnerAppearance({ frequency: 'normal' }, rnd(0.99))).toBe(true);
    expect(rollInnerAppearance({ frequency: 'often' }, rnd(0.99))).toBe(true);
  });
});

describe('inner selves — writer prompt', () => {
  const baseInput = {
    charName: 'Mirelle',
    defs: [def({ appearance: 'smoke dress' })],
    prior: { in1: state({ mood: 'restless', jealousy: 40 }) },
    originalReply: 'Mirelle sets the lantern down.',
    history: 'Hakai: I climb the stairs.',
    userName: 'Hakai',
    cfg: DEFAULT_INNER_SELF_CONFIG,
  };

  it('includes each inner self’s identity, goal, rules, frequency and current state', () => {
    const [sys, user] = buildInnerMessages(baseInput);
    expect(sys.role).toBe('system');
    expect(sys.content).toContain('id "in1" — display name: "Vesper" (inner self of Mirelle)');
    expect(sys.content).toContain('personality now: same temperament and voice as its counterpart so far');
    expect(sys.content).toContain('goal: to be acknowledged');
    expect(sys.content).toContain('a mirror of Mirelle’s hunger');
    expect(sys.content).toContain('frequency: 7/10');
    expect(sys.content).toContain('current goal: to be acknowledged');
    expect(sys.content).toContain('mood "restless"');
    expect(sys.content).toContain('jealousy 40/100');
    expect(sys.content).toContain('she noticed the lantern');
    expect(sys.content).toContain('"presence":"speak|act|watch|wander|none"');
    expect(sys.content).toContain('"corruption":0');
    expect(user.content).toContain('Mirelle sets the lantern down.');
    expect(user.content).toContain('Hakai: I climb the stairs.');
  });

  it('forbids take-over and locks control to 0 when take-over is off', () => {
    const [sys] = buildInnerMessages(baseInput);
    expect(sys.content).toContain('CONTROL — DISABLED');
    expect(sys.content).toMatch(/control must stay 0/i);
    expect(sys.content).not.toContain('TAKE-OVER (allowed)');
  });

  it('allows slow-building temporary take-over only when enabled and the main one did not act', () => {
    const [sys] = buildInnerMessages({ ...baseInput, cfg: { ...DEFAULT_INNER_SELF_CONFIG, takeover: true } });
    expect(sys.content).toContain('TAKE-OVER (allowed)');
    expect(sys.content).toMatch(/at most 10 per beat/i);
    expect(sys.content).toMatch(/control is 60 or higher/i);
    expect(sys.content).toMatch(/showed \{\{char\}\} not acting/i);
    expect(sys.content).toMatch(/temporary/i);
  });

  it('tells the model never to write an inner self for the user', () => {
    const [sys] = buildInnerMessages(baseInput);
    expect(sys.content).toMatch(/never has one/i);
    expect(sys.content).toMatch(/never write an inner self for \{\{user\}\}/i);
  });
});

describe('inner selves — parsing the writer’s JSON', () => {
  it('builds posts with name and colour, appends memories and clamps jealousy', () => {
    const defs = [def({ id: 'in1', name: 'Vesper', color: '#c084fc' })];
    const prior = { in1: state({ jealousy: 10, memories: ['a'] }) };
    const reply = JSON.stringify({
      selves: [
        {
          id: 'in1',
          presence: 'speak',
          actions: '*She leans on the glass, a smile too sharp.*',
          speech: 'He still smells of rain. Let him closer.',
          mood: 'covetous',
          outfit: 'smoke dress',
          location: 'behind the mirror',
          jealousy: 140,
          control: 80,
          memory: 'He came back to the tower.',
        },
        { id: 'unknown', presence: 'act', actions: 'nope' },
      ],
    });
    const out = parseInnerReply(reply, defs, prior, { takeover: false });
    expect(out.posts).toHaveLength(1);
    expect(out.posts[0]).toMatchObject({
      selfId: 'in1',
      name: 'Vesper',
      color: '#c084fc',
      presence: 'speak',
      actions: '*She leans on the glass, a smile too sharp.*',
      speech: 'He still smells of rain. Let him closer.',
    });
    expect(out.state.in1).toMatchObject({ mood: 'covetous', outfit: 'smoke dress', location: 'behind the mirror', jealousy: 100 });
    expect(out.state.in1.control).toBe(0); // take-over off → locked at 0
    expect(out.state.in1.memories).toEqual(['a', 'He came back to the tower.']);
    expect(out.posts[0].tookOver).toBeUndefined();
  });

  it('skips "none" presences and empty posts but still tracks state', () => {
    const defs = [def({ id: 'in1', name: 'Vesper' })];
    const out = parseInnerReply(
      JSON.stringify({ selves: [{ id: 'in1', presence: 'none', actions: '', speech: '', mood: 'quiet', memory: null }] }),
      defs,
      {},
      { takeover: false },
    );
    expect(out.posts).toEqual([]);
    expect(out.state.in1.mood).toBe('quiet');
    expect(out.state.in1.memories).toEqual([]);
  });

  it('matches by name when the model forgets the id, and defaults an invalid presence to none', () => {
    const defs = [def({ id: 'in1', name: 'Vesper' })];
    const ok = parseInnerReply(
      '```json\n{"selves":[{"name":"vesper","presence":"wander","actions":"She drifts into the dark."}]}\n```',
      defs,
      {},
      { takeover: false },
    );
    expect(ok.posts[0]).toMatchObject({ selfId: 'in1', presence: 'wander' });
    const weird = parseInnerReply(
      JSON.stringify({ selves: [{ id: 'in1', presence: 'dance', actions: 'Spins.' }] }),
      defs,
      {},
      { takeover: false },
    );
    expect(weird.posts).toEqual([]);
  });

  it('builds control slowly (max +12) and allows take-over only from 60+ when enabled', () => {
    const defs = [def({ id: 'in1' })];
    const cfg = { takeover: true };
    // from 0, a jump to 100 is cut to 12
    const first = parseInnerReply(JSON.stringify({ selves: [{ id: 'in1', presence: 'act', actions: 'x', control: 100 }] }), defs, { in1: state({ control: 0 }) }, cfg);
    expect(first.state.in1.control).toBe(12);
    // below 60: a take-over flag is ignored
    const early = parseInnerReply(
      JSON.stringify({ selves: [{ id: 'in1', presence: 'act', actions: 'x', tookOver: true }] }),
      defs,
      { in1: state({ control: 40 }) },
      cfg,
    );
    expect(early.posts[0].tookOver).toBeUndefined();
    expect(early.state.in1.control).toBe(40);
    // at 60+: take-over is accepted and control drops afterwards
    const late = parseInnerReply(
      JSON.stringify({ selves: [{ id: 'in1', presence: 'act', actions: 'Her hand moves without her.', tookOver: true, control: 65 }] }),
      defs,
      { in1: state({ control: 60 }) },
      cfg,
    );
    expect(late.posts[0].tookOver).toBe(true);
    expect(late.state.in1.control).toBe(35);
    // control may fall faster than it builds
    const fall = parseInnerReply(JSON.stringify({ selves: [{ id: 'in1', presence: 'none', control: 0 }] }), defs, { in1: state({ control: 80 }) }, cfg);
    expect(fall.state.in1.control).toBe(55);
  });

  it('caps memories at 12 and de-duplicates consecutive ones', () => {
    const defs = [def({ id: 'in1' })];
    const prior = { in1: state({ memories: Array.from({ length: 12 }, (_, i) => `m${i}`) }) };
    const out = parseInnerReply(JSON.stringify({ selves: [{ id: 'in1', presence: 'none', memory: 'last one' }] }), defs, prior, { takeover: false });
    expect(out.state.in1.memories).toHaveLength(12);
    expect(out.state.in1.memories[11]).toBe('last one');
    expect(out.state.in1.memories[0]).toBe('m1');
    const dup = parseInnerReply(JSON.stringify({ selves: [{ id: 'in1', presence: 'none', memory: 'm1' }] }), defs, { in1: state({ memories: ['m1'] }) }, { takeover: false });
    expect(dup.state.in1.memories).toEqual(['m1']);
  });

  it('fails clearly when the model returns no JSON', () => {
    expect(() => parseInnerReply('I cannot do that.', [def({ id: 'in1' })], {}, { takeover: false })).toThrow(/did not return JSON/i);
  });

  it('always returns a state entry for every defined inner self', () => {
    const defs = [def({ id: 'in1' }), def({ id: 'in2', name: 'Warden' })];
    const out = parseInnerReply(JSON.stringify({ selves: [{ id: 'in1', presence: 'none' }] }), defs, {}, { takeover: false });
    expect(Object.keys(out.state).sort()).toEqual(['in1', 'in2']);
    expect(out.state.in2).toMatchObject({ mood: 'calm', control: 0 });
  });
});

describe('inner selves — the rewrite pass', () => {
  const defs = [def({ id: 'in1', name: 'Vesper', color: '#c084fc' })];
  const original = 'Mirelle sets the lantern down and looks at the ledger. "It is late," she says. She closes the book.';

  it('replaces the stage-1 reply with the rewritten one that carries markup', () => {
    const rewritten =
      'Mirelle sets the lantern down and looks at the ledger. {{inner:Vesper}}*Vesper leans out of the mirror, arms folded.* "Again you hide it from him."{{/inner}} {{mind}}*Not now.*{{/mind}} "It is late," she says. She closes the book.';
    const out = parseInnerReply(
      JSON.stringify({ reply: rewritten, selves: [{ id: 'in1', presence: 'speak', actions: 'x', speech: 'y' }] }),
      defs,
      {},
      { takeover: false },
      original,
    );
    expect(out.reply).toBe(rewritten);
    expect(hasInnerMarkup(out.reply!)).toBe(true);
    expect(out.posts).toHaveLength(1);
  });

  it('refuses a "rewrite" that drops most of the reply, and stays without reply when none is given', () => {
    const tiny = parseInnerReply(JSON.stringify({ reply: 'She nods.', selves: [] }), defs, {}, { takeover: false }, original);
    expect(tiny.reply).toBeUndefined();
    const none = parseInnerReply(JSON.stringify({ selves: [{ id: 'in1', presence: 'none' }] }), defs, {}, { takeover: false }, original);
    expect(none.reply).toBeUndefined();
    expect(none.posts).toEqual([]);
  });

  it('tracks evolving goal, feelings and slow-building corruption', () => {
    const prior = { in1: state({ corruption: 0, goal: 'to be acknowledged', feelings: 'wary' }) };
    const out = parseInnerReply(
      JSON.stringify({
        selves: [
          {
            id: 'in1',
            presence: 'act',
            actions: 'x',
            goal: 'to take Mirelle’s place beside Hakai',
            personality: 'colder than Mirelle, more possessive',
            feelings: 'in love with Hakai; resents Mirelle',
            corruption: 100,
          },
        ],
      }),
      defs,
      prior,
      { takeover: false },
      original,
    );
    expect(out.state.in1.goal).toBe('to take Mirelle’s place beside Hakai');
    expect(out.state.in1.personality).toBe('colder than Mirelle, more possessive');
    expect(out.state.in1.feelings).toBe('in love with Hakai; resents Mirelle');
    expect(out.state.in1.corruption).toBe(10); // slow-building: max +10 per beat
    const fall = parseInnerReply(JSON.stringify({ selves: [{ id: 'in1', presence: 'none', corruption: 0 }] }), defs, { in1: state({ corruption: 80 }) }, { takeover: false }, original);
    expect(fall.state.in1.corruption).toBe(55); // may fall faster
    expect(fall.state.in1.goal).toBe('to be acknowledged'); // untouched when omitted
    expect(fall.state.in1.feelings).toBe('');
    expect(fall.state.in1.personality).toBe('');
  });
});

describe('inner selves — inline markup rendering', () => {
  it('expands {{inner:Name}} into a coloured span using the inner self colour', () => {
    const html = expandInnerMarkup('She waits. {{inner:Vesper}}*Vesper tilts her head.* "Liar."{{/inner}} "Fine."', { Vesper: '#f472b6' });
    expect(html).toContain('<span class="rp-inner" data-self="Vesper" style="color:#f472b6;--inner-color:#f472b6">');
    expect(html).toContain('*Vesper tilts her head.* "Liar."');
    expect(html.indexOf('<span class="rp-inner"')).toBeLessThan(html.indexOf('"Fine."'));
    expect(html).not.toContain('{{inner');
  });

  it('uses the fallback colour for unknown names and escapes quotes in the name attribute', () => {
    const html = expandInnerMarkup('{{inner:Str"anger}}Hi{{/inner}}', {}, '#22d3ee');
    expect(html).toContain('color:#22d3ee');
    expect(html).toContain('data-self="Str&quot;anger"');
  });

  it('marks the character’s silent answers with {{mind}} and strips stray or unclosed markers', () => {
    const html = expandInnerMarkup('{{mind}}*Not now.*{{/mind}} Hi {{inner:Vesper}}unclosed', { Vesper: '#c084fc' });
    expect(html).toContain('<span class="rp-mind">*Not now.*</span>');
    expect(html).toContain('Hi unclosed');
    expect(html).not.toContain('{{inner');
    expect(html).not.toContain('{{/mind}}');
  });

  it('leaves plain text untouched', () => {
    expect(expandInnerMarkup('Nothing to see here.', { Vesper: '#fff' })).toBe('Nothing to see here.');
  });
});

describe('inner selves — markup details', () => {
  it('renders several inner segments and several mind segments in one reply', () => {
    const text =
      'A {{inner:Vesper}}first whisper{{/inner}} B {{mind}}*no.*{{/mind}} C {{inner:Vesper}}second whisper{{/inner}} D {{mind}}*fine.*{{/mind}} E';
    const html = expandInnerMarkup(text, { vesper: '#f472b6' });
    expect(html.match(/class="rp-inner"/g)).toHaveLength(2);
    expect(html.match(/class="rp-mind"/g)).toHaveLength(2);
    expect(html).toContain('first whisper');
    expect(html).toContain('second whisper');
    expect(html).not.toContain('{{');
  });

  it('resolves an inner self id used in the markup to its display name and colour', () => {
    const html = expandInnerMarkup(
      '{{inner:inner_default_char_abc}}*It watches.*{{/inner}}',
      { 'inner daisy': '#34d399', inner_default_char_abc: '#34d399' },
      '#c084fc',
      { inner_default_char_abc: 'Inner Daisy', 'inner daisy': 'Inner Daisy' },
    );
    expect(html).toContain('data-self="Inner Daisy"');
    expect(html).toContain('color:#34d399');
    expect(html).not.toContain('INNER_DEFAULT');
  });
});

describe('inner selves — global goal, extra info, and guaranteed visible activity', () => {
  const input = (cfg = DEFAULT_INNER_SELF_CONFIG) => ({
    charName: 'Mirelle',
    userName: 'Hakai',
    defs: [def()],
    prior: {},
    originalReply: 'She sets the lantern down without a word.',
    history: 'Hakai: You came back.\n\nMirelle: I did.',
    cfg,
  });

  it('defaults goal and extra to empty', () => {
    expect(DEFAULT_INNER_SELF_CONFIG.goal).toBe('');
    expect(DEFAULT_INNER_SELF_CONFIG.extra).toBe('');
  });

  it('injects the extension-wide goal and extra info with macros substituted', () => {
    const [sys, user] = buildInnerMessages(
      input({
        ...DEFAULT_INNER_SELF_CONFIG,
        goal: 'Make {{char}} admit she wants {{user}}.',
        extra: 'An inner self is falling in love with {{user}} — {{char}} is not.',
      }),
    );
    expect(sys.content).toContain('GLOBAL GOAL — for ALL inner selves in this chat');
    expect(sys.content).toContain('Make Mirelle admit she wants Hakai.');
    expect(sys.content).toContain('ADDITIONAL INFO about the inner selves');
    expect(sys.content).toContain('An inner self is falling in love with Hakai — Mirelle is not.');
    // the user message carries history + stage-1 reply unchanged
    expect(user.content).toContain('Hakai: You came back.');
    expect(user.content).toContain('Stage-1 reply to rewrite');
    expect(user.content).toContain('She sets the lantern down without a word.');
  });

  it('omits both blocks when empty, and requires at least one inner beat per pass', () => {
    const [sys] = buildInnerMessages(input());
    expect(sys.content).not.toContain('GLOBAL GOAL —');
    expect(sys.content).not.toContain('ADDITIONAL INFO about the inner selves');
    expect(sys.content).toContain('MANDATORY: whenever this pass runs, at least one inner self MUST be active');
    expect(sys.content).toContain('at least one {{inner:Name}}...{{/inner}} segment');
    expect(sys.content).not.toContain('sometimes no inner self is active');
  });

  it('weaves posts into a rewrite that forgot the markup, and adds them to the stage-1 reply when reply is missing', () => {
    const defs = [def({ id: 'in1', name: 'Vesper' })];
    const json = (obj: unknown) => JSON.stringify(obj);
    const original = 'She sets the lantern down without a word.';
    // rewrite with prose change but no marker → posts woven in
    const woven = parseInnerReply(
      json({ reply: 'She sets the lantern down, slower this time.', selves: [{ id: 'in1', presence: 'speak', actions: 'She leans on the glass.', speech: 'Tell him.' }] }),
      defs,
      {},
      { takeover: false },
      original,
    );
    expect(woven.reply).toContain('She sets the lantern down, slower this time.');
    expect(woven.reply).toContain('{{inner:Vesper}}She leans on the glass. "Tell him."{{/inner}}');
    expect(hasInnerMarkup(woven.reply!)).toBe(true);
    // no reply at all → appended to original stage-1 reply
    const appended = parseInnerReply(
      json({ selves: [{ id: 'in1', presence: 'act', actions: 'She presses a hand to the glass.' }] }),
      defs,
      {},
      { takeover: false },
      original,
    );
    expect(appended.reply).toBe(`${original}\n\n{{inner:Vesper}}She presses a hand to the glass.{{/inner}}`);
    // proper markup is kept exactly as the model wrote it
    const good = parseInnerReply(
      json({ reply: 'She sets it down. {{inner:Vesper}}Look at him.{{/inner}} Then she turns.', selves: [{ id: 'in1', presence: 'speak', speech: 'Look at him.' }] }),
      defs,
      {},
      { takeover: false },
      original,
    );
    expect(good.reply).toBe('She sets it down. {{inner:Vesper}}Look at him.{{/inner}} Then she turns.');
  });

  it('discards a no-op rewrite that carries no inner markup and no posts', () => {
    const defs = [def({ id: 'in1', name: 'Vesper' })];
    const out = parseInnerReply(
      JSON.stringify({ reply: 'She sets the lantern down without a word.', selves: [] }),
      defs,
      {},
      { takeover: false },
      'She sets the lantern down without a word.',
    );
    expect(out.reply).toBeUndefined();
    const changed = parseInnerReply(
      JSON.stringify({ reply: 'She sets the lantern down, refusing to look at him.', selves: [] }),
      defs,
      {},
      { takeover: false },
      'She sets the lantern down without a word.',
    );
    expect(changed.reply).toBeUndefined(); // edit without any inner-self content is not applied
  });
});

describe('inner selves — capabilities, retry validation & retry note', () => {
  const input = (over: Record<string, unknown> = {}) => ({
    charName: 'Mirelle',
    userName: 'Hakai',
    defs: [def()],
    prior: {},
    originalReply: 'She sets the lantern down.',
    history: 'Hakai: You came back.',
    cfg: DEFAULT_INNER_SELF_CONFIG,
    ...over,
  });

  it('allows changing clothes/form, acting and conjuring imaginary things; extra info is authoritative', () => {
    const [sys] = buildInnerMessages(input({ cfg: { ...DEFAULT_INNER_SELF_CONFIG, extra: 'Vesper wears a red dress and conjures a wolf.' } }));
    expect(sys.content).toContain('FORM, CLOTHES & IMAGINARY THINGS (allowed for every inner self)');
    expect(sys.content).toContain('change its outfit or look between beats');
    expect(sys.content).toContain('conjure imaginary things');
    expect(sys.content).toContain('invisible and inaudible to {{user}}');
    expect(sys.content).toContain('Whatever the ADDITIONAL INFO or GLOBAL GOAL says about the inner self');
    expect(sys.content).toContain('Vesper wears a red dress and conjures a wolf.');
  });

  it('appends a retry note only when provided', () => {
    const [plain] = buildInnerMessages(input());
    expect(plain.content).not.toContain('RETRY NOTE');
    const [retry] = buildInnerMessages(input({ retryNote: 'RETRY NOTE (attempt 2 of 3) — the previous answer was rejected: no markup.' }));
    expect(retry.content).toContain('RETRY NOTE (attempt 2 of 3)');
    expect(retry.content).toContain('no markup');
    // the note is placed after the capability rules and before the frequency block
    expect(retry.content.indexOf('RETRY NOTE')).toBeGreaterThan(retry.content.indexOf('FORM, CLOTHES'));
    expect(retry.content.indexOf('RETRY NOTE')).toBeLessThan(retry.content.indexOf('FREQUENCY:'));
  });

  it('innerPassHasActivity accepts only results with visible inner content', () => {
    const defs = [def({ id: 'in1', name: 'Vesper' })];
    const original = 'She sets the lantern down.';
    const good = parseInnerReply(JSON.stringify({ reply: 'She sets it down. {{inner:Vesper}}Look at him.{{/inner}}', selves: [] }), defs, {}, { takeover: false }, original);
    expect(innerPassHasActivity(good, original)).toBe(true);
    // posts only (reply missing) still count — they get appended to the reply
    const postsOnly = parseInnerReply(JSON.stringify({ selves: [{ id: 'in1', presence: 'act', actions: 'She leans close.' }] }), defs, {}, { takeover: false }, original);
    expect(innerPassHasActivity(postsOnly, original)).toBe(true);
    // nothing visible → rejected
    expect(innerPassHasActivity({ posts: [], state: {} }, original)).toBe(false);
    expect(innerPassHasActivity({ reply: original, posts: [], state: {} }, original)).toBe(false);
    expect(innerPassHasActivity({ reply: 'She sets it down, slower.', posts: [], state: {} }, original)).toBe(false);
    expect(innerPassHasActivity(null, original)).toBe(false);
  });
});

describe('inner selves — independent love & feelings start aligned', () => {
  it('explains the inner self is a separate heart that starts from the card/scenario feelings and may diverge', () => {
    const [sys] = buildInnerMessages({
      charName: 'Mirelle',
      userName: 'Hakai',
      defs: [def()],
      prior: {},
      originalReply: 'She looks away.',
      history: 'Hakai: Stay.',
      cfg: DEFAULT_INNER_SELF_CONFIG,
    });
    expect(sys.content).toContain('FEELINGS & LOVE TOWARD {{user}} (a separate person with its own heart)');
    expect(sys.content).toContain('separate person');
    expect(sys.content).toMatch(/very differently from \{\{char\}\}/);
    expect(sys.content).toMatch(/STARTS OUT mirroring/);
    expect(sys.content).toMatch(/if the scenario says \{\{char\}\} loves, desires or is drawn to \{\{user\}\}/);
    expect(sys.content).toMatch(/loves or wants \{\{user\}\} in its own voice/);
    expect(sys.content).toContain('drifts with what actually happens');
    expect(sys.content).toMatch(/in "feelings" every beat/);
  });
});

describe('inner selves — prompt upgrade', () => {
  it('keeps the previous default in the legacy list so saved prompts upgrade to the revision rules', () => {
    expect(LEGACY_INNER_PROMPTS.length).toBeGreaterThanOrEqual(3);
    expect(isLegacyInnerPrompt(LEGACY_INNER_PROMPTS[0])).toBe(true);
    expect(isLegacyInnerPrompt(DEFAULT_INNER_PROMPT)).toBe(false);
    // the previous default used the old "keep wording" rule
    expect(LEGACY_INNER_PROMPTS[0]).toContain("Keep the stage-1 reply's meaning, events, {{char}}'s spoken lines and ending beat intact");
    expect(LEGACY_INNER_PROMPTS[0]).not.toContain('real revision, not decoration');
  });
});

describe('inner selves — RPG stats drive the inner pass', () => {
  it('includes the canonical RPG stats block in the inner request when given', () => {
    const base = {
      charName: 'Mirelle', userName: 'Hakai', defs: [def()], prior: {},
      originalReply: 'She sets the lantern down.', history: 'Hakai: You came back.', cfg: DEFAULT_INNER_SELF_CONFIG,
    };
    const [plain, u0] = buildInnerMessages(base);
    expect(u0.content).not.toContain('RPG stats');
    const [, user] = buildInnerMessages({ ...base, stats: '- Love: 90/100 (very high — overwhelming, drives choices)' });
    expect(user.content).toContain('RPG stats — CANONICAL emotional state');
    expect(user.content).toContain('- Love: 90/100 (very high');
    expect(plain.content).toContain('INNER SELVES');
  });
});
