import { describe, expect, it } from 'vitest';
import { blankCharacter } from '../src/lib/card';
import {
  DEFAULT_INNER_PROMPT,
  DEFAULT_INNER_SELF_CONFIG,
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

  it('gives a card without inners one implicit default that belongs to that character', () => {
    const defs = effectiveInnerSelves(char());
    expect(defs).toHaveLength(1);
    expect(defs[0].name).toBe('Mirelle\'s inner self');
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
    expect(rollInnerAppearance({ frequency: 'normal' }, rnd(0.6))).toBe(true);
    expect(rollInnerAppearance({ frequency: 'normal' }, rnd(0.7))).toBe(false);
    expect(rollInnerAppearance({ frequency: 'often' }, rnd(0.94))).toBe(true);
    expect(rollInnerAppearance({ frequency: 'often' }, rnd(0.97))).toBe(false);
  });
});

describe('inner selves — writer prompt', () => {
  const baseInput = {
    charName: 'Mirelle',
    defs: [def({ appearance: 'smoke dress' })],
    prior: { in1: state({ mood: 'restless', jealousy: 40 }) },
    reply: 'Mirelle sets the lantern down.',
    history: 'Hakai: I climb the stairs.',
    userName: 'Hakai',
    cfg: DEFAULT_INNER_SELF_CONFIG,
  };

  it('includes each inner self’s identity, goal, rules, frequency and current state', () => {
    const [sys, user] = buildInnerMessages(baseInput);
    expect(sys.role).toBe('system');
    expect(sys.content).toContain('id "in1" — Vesper (inner self of Mirelle)');
    expect(sys.content).toContain('goal: to be acknowledged');
    expect(sys.content).toContain('a mirror of Mirelle’s hunger');
    expect(sys.content).toContain('frequency: 7/10');
    expect(sys.content).toContain('mood "restless"');
    expect(sys.content).toContain('jealousy 40/100');
    expect(sys.content).toContain('she noticed the lantern');
    expect(sys.content).toContain('"presence":"speak|act|watch|wander|none"');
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
    expect(sys.content).toMatch(/did not act in the reply/i);
    expect(sys.content).toMatch(/temporary/i);
  });

  it('tells the model never to write an inner self for the user', () => {
    const [sys] = buildInnerMessages(baseInput);
    expect(sys.content).toMatch(/\{\{user\}\} NEVER has one/i);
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
