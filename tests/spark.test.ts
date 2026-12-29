import { describe, expect, it } from 'vitest';
import { blankCharacter, normalizeCard } from '../src/lib/card';
import { DEFAULT_SETTINGS } from '../src/lib/presets';
import {
  DEFAULT_SPARK,
  DEFAULT_SPARK_STATUS_PROMPT,
  SPARK_BURSTS,
  SPARK_SKINS,
  SPARK_STAGE_LABEL,
  buildSparkMessages,
  buildSparkProfileMessages,
  buildSparkStatusMessages,
  bubbleToMessage,
  clampSparkConfig,
  cleanSms,
  deriveAutoProfile,
  deriveProfile,
  detectAge,
  detectSkin,
  distanceLabel,
  excerpt,
  effectiveSparkStatus,
  fallbackFollowUp,
  fallbackOpener,
  fallbackStatusUpdate,
  gapText,
  generateSpark,
  generateSparkProfile,
  generateSparkStatus,
  makeSparkChat,
  normalizeDatingProfile,
  parseSparkProfileDraft,
  parseSparkReply,
  parseSparkStatusUpdate,
  personaFromSettings,
  photoEmoji,
  pickSparkBurst,
  roleplayChats,
  seedSparkStatus,
  sparkBurstInstruction,
  sparkChatForChar,
  sparkChats,
  sparkDayLabel,
  sparkLastBurst,
  sparkDeck,
  sparkHistoryPrompts,
  sparkPreviewText,
  sparkReadState,
  sparkStageFrom,
  sparkStatusBlock,
  sparkTranscript,
  statusBand,
  unreadCount,
  voiceWave,
} from '../src/lib/spark';
import { mergePersistedSettings } from '../src/store/settings';
import type { Character, Chat, ChatMessage, DatingProfile, SparkConfig } from '../src/types';

function card(over: Partial<Character> = {}): Character {
  return { ...blankCharacter(), name: 'Mirelle', id: 'char_test', createdAt: 10, updatedAt: 10, ...over };
}

const persona = { name: 'Hakai', age: 29, city: 'Prague', bio: 'drifter with opinions', interests: ['coffee', 'ruins'] };

describe('spark — defaults & profile derivation', () => {
  it('ships in default settings, off the deck, double-text on', () => {
    expect(DEFAULT_SETTINGS.spark).toBeTruthy();
    expect(DEFAULT_SETTINGS.spark.doubleText).toBe(true);
    expect(DEFAULT_SETTINGS.spark.doubleTextDelay).toBe(75);
    expect(DEFAULT_SETTINGS.spark.maxFollows).toBe(2);
    expect(Object.keys(DEFAULT_SETTINGS.spark.swiped)).toHaveLength(0);
    expect(DEFAULT_SPARK.age).toBeNull();
  });

  it('picks the app skin from the card world', () => {
    expect(detectSkin(card({ description: 'A knight of the pale kingdom, sworn to the throne.' }))).toBe('mirror');
    expect(detectSkin(card({ description: 'A starship pilot who hacks neural links on the station.' }))).toBe('holo');
    expect(detectSkin(card({ description: 'A barista who loves rainy Sundays and her cat.' }))).toBe('spark');
    expect(SPARK_SKINS.mirror.name).toBe('Looking Glass');
    expect(SPARK_SKINS.holo.name).toBe('NovaLink');
    expect(SPARK_SKINS.spark.matchTitle).toBe("It's a match!");
  });

  it('derives age, headline, bio and interests from the card text', () => {
    const c = card({
      name: 'Seren',
      description: 'Seren is a 27 years old cartographer from the castle who spends her evenings reading books and drinking tea.',
      tags: ['cartography', 'tea'],
    });
    expect(detectAge(c)).toBe(27);
    const p = deriveAutoProfile(c);
    expect(p.age).toBe(27);
    expect(p.skin).toBe('mirror');
    expect(p.tagline.length).toBeGreaterThan(2);
    expect(p.bio).toContain('cartographer');
    expect(p.bio).not.toContain('{{');
    expect(p.interests.length).toBeGreaterThanOrEqual(3);
    expect(p.interests).toContain('cartography');
    expect(p.interests.some((i) => i === 'tea' || i === 'coffee')).toBe(true);
    expect(p.lookingFor).toContain('crossing worlds');
  });

  it('falls back to a deterministic adult age and ignores under-18 mentions', () => {
    const a = deriveAutoProfile(card({ id: 'char_x' }));
    const b = deriveAutoProfile(card({ id: 'char_x' }));
    expect(a.age).toBe(b.age);
    expect(a.age).toBeGreaterThanOrEqual(21);
    expect(a.age).toBeLessThanOrEqual(33);
    expect(detectAge(card({ description: 'She is 16 years old.' }))).toBeNull();
    expect(deriveAutoProfile(card({ description: 'A 16 years old apprentice.' })).age).toBeGreaterThanOrEqual(21);
  });

  it('stored dating overrides only replace the fields that are filled', () => {
    const c = card({
      name: 'Nyx',
      description: 'A starship mechanic who reads poetry.',
      dating: { age: 31, tagline: '', bio: 'only this bio', interests: ['poetry'], lookingFor: '', skin: 'spark' },
    });
    const p = deriveProfile(c);
    expect(p.age).toBe(31);
    expect(p.bio).toBe('only this bio');
    expect(p.interests).toEqual(['poetry']);
    expect(p.skin).toBe('spark'); // manual override beats auto-detection (holo)
    expect(p.tagline.length).toBeGreaterThan(2); // still derived
    expect(p.lookingFor.length).toBeGreaterThan(2);
  });

  it('normalizes and sanitizes stored dating profiles', () => {
    expect(normalizeDatingProfile(null)).toBeUndefined();
    expect(normalizeDatingProfile({})).toBeUndefined();
    expect(normalizeDatingProfile({ age: 12 })).toBeUndefined();
    const p = normalizeDatingProfile({ age: '24', tagline: '  hello there  ', bio: 'b'.repeat(900), interests: 'a, b,, a', skin: 'warp' });
    expect(p).toMatchObject({ age: 24, tagline: 'hello there', bio: 'b'.repeat(600), interests: ['a', 'b'] });
    expect(p?.skin).toBeUndefined();
  });

  it('normalizeCard keeps the dating profile', () => {
    const c = normalizeCard({ name: 'Vale', dating: { age: 30, bio: 'hi', interests: 'x, y', skin: 'holo' } });
    expect(c.dating).toMatchObject({ age: 30, bio: 'hi', interests: ['x', 'y'], skin: 'holo' });
    const plain = normalizeCard({ name: 'Vale' });
    expect(plain.dating).toBeUndefined();
  });

  it('excerpt strips markup and ellipsizes long text', () => {
    expect(excerpt('**Bold** {{user}} <b>tag</b> text', 100)).toBe('Bold tag text');
    const long = excerpt('word '.repeat(80), 60);
    expect(long.length).toBeLessThanOrEqual(61);
  });
});

describe('spark — settings & deck', () => {
  it('clamps Spark config on load', () => {
    const merged = mergePersistedSettings(DEFAULT_SETTINGS, {
      spark: {
        age: 9,
        city: 'c'.repeat(200),
        bio: 'b'.repeat(900),
        interests: 'i'.repeat(500),
        doubleText: false,
        doubleTextDelay: 5,
        maxFollows: 99,
        swiped: { char_a: 'l', char_b: 'p', char_c: 'x', ['k'.repeat(200)]: 'l' } as unknown as Record<string, 'p' | 'l'>,
      } as SparkConfig,
    });
    expect(merged.spark.age).toBeNull();
    expect(merged.spark.city).toHaveLength(80);
    expect(merged.spark.bio).toHaveLength(600);
    expect(merged.spark.interests).toHaveLength(300);
    expect(merged.spark.doubleText).toBe(false);
    expect(merged.spark.doubleTextDelay).toBe(20);
    expect(merged.spark.maxFollows).toBe(5);
    expect(merged.spark.swiped).toEqual({ char_a: 'l', char_b: 'p' });
    const kept = clampSparkConfig(DEFAULT_SPARK, { age: 33, doubleTextDelay: 5000, maxFollows: 0 });
    expect(kept.age).toBe(33);
    expect(kept.doubleTextDelay).toBe(1800);
    expect(kept.maxFollows).toBe(1);
  });

  it('deck shows unswiped cards, favourites first, then newest', () => {
    const cards = [
      card({ id: 'a', name: 'A', createdAt: 1, fav: false }),
      card({ id: 'b', name: 'B', createdAt: 3, fav: true }),
      card({ id: 'c', name: 'C', createdAt: 2, fav: false }),
      card({ id: 'd', name: 'D', createdAt: 5, fav: false }),
    ];
    const deck = sparkDeck(cards, { c: 'l' });
    expect(deck.map((x) => x.id)).toEqual(['b', 'd', 'a']);
    const deals = makeSparkChat({ id: 'char_b', name: 'B' }, 1000);
    expect(deals.mode).toBe('spark');
    expect(deals.spark).toEqual({ matchedAt: 1000, follows: 0 });
    expect(deals.messages).toEqual([]);
  });

  it('splits roleplay chats from spark chats and finds a match chat', () => {
    const rp: Chat = { id: 'r1', characterId: 'char_b', title: 'B', createdAt: 1, updatedAt: 1, messages: [] };
    const sp: Chat = makeSparkChat({ id: 'char_b', name: 'B' }, 5);
    expect(roleplayChats([rp, sp]).map((c) => c.id)).toEqual(['r1']);
    expect(sparkChats([rp, sp]).map((c) => c.id)).toEqual([sp.id]);
    expect(sparkChatForChar([rp, sp], 'char_b')?.id).toBe(sp.id);
    expect(sparkChatForChar([rp], 'char_b')).toBeUndefined();
  });

  it('distance labels depend on the skin', () => {
    const spark: DatingProfile = { age: 25, tagline: '', bio: '', interests: [], lookingFor: '', skin: 'spark' };
    expect(distanceLabel('char_1', spark)).toMatch(/^\d km away$/);
    expect(distanceLabel('char_1', { ...spark, skin: 'mirror' })).toContain('years apart');
    expect(distanceLabel('char_1', { ...spark, skin: 'holo' })).toContain('jumps away');
    expect(distanceLabel('char_1', spark)).toBe(distanceLabel('char_1', spark));
  });

  it('persona falls back to the user description excerpt', () => {
    const p = personaFromSettings({
      ...DEFAULT_SETTINGS,
      userName: 'Hakai',
      userDescription: 'A tired traveller with a soft spot for ruins. Speaks little.',
      spark: { ...DEFAULT_SPARK, age: 30, city: 'Prague', interests: 'coffee, maps' },
    });
    expect(p.name).toBe('Hakai');
    expect(p.age).toBe(30);
    expect(p.city).toBe('Prague');
    expect(p.bio).toContain('tired traveller');
    expect(p.interests).toEqual(['coffee', 'maps']);
  });
});

describe('spark — reply parsing & message helpers', () => {
  it('parses the strict JSON format into text / photo / voice bubbles', () => {
    const raw = JSON.stringify({
      messages: [
        { text: 'hey 👋' },
        { photo: { of: 'my cat asleep on a stack of books', caption: 'the real boss' } },
        { voice: { text: 'listen, about tonight', sec: 8 } },
      ],
    });
    const out = parseSparkReply(raw);
    expect(out).toEqual([
      { kind: 'text', text: 'hey 👋' },
      { kind: 'photo', of: 'my cat asleep on a stack of books', caption: 'the real boss' },
      { kind: 'voice', text: 'listen, about tonight', sec: 8 },
    ]);
  });

  it('tolerates fences, bare arrays and shorthand media', () => {
    const fenced = '```json\n[{"message":"first"},{"picture":"a rooftop at dusk"}]\n```';
    expect(parseSparkReply(fenced)).toEqual([
      { kind: 'text', text: 'first' },
      { kind: 'photo', of: 'a rooftop at dusk', caption: undefined },
    ]);
    const shorthand = parseSparkReply('Sure! {"messages":[{"voice":"hey you","sec":99},"second line"]}');
    expect(shorthand[0]).toEqual({ kind: 'voice', text: 'hey you', sec: 6 });
    expect(shorthand[1]).toEqual({ kind: 'text', text: 'second line' });
  });

  it('falls back to plain text lines, stripping roleplay actions and markdown', () => {
    const raw = 'Mirelle: *she leans against the doorframe, smiling* **stop it** 😏\n\nok but what are you doing tonight?';
    const out = parseSparkReply(raw, 'Mirelle');
    expect(out).toEqual([
      { kind: 'text', text: 'stop it 😏' },
      { kind: 'text', text: 'ok but what are you doing tonight?' },
    ]);
    const marked = parseSparkReply('[photo: a sword laid across two chairs — my pride and joy]\n[voice: I never do this, but hi (9s)]');
    expect(marked[0]).toEqual({ kind: 'photo', of: 'a sword laid across two chairs', caption: 'my pride and joy' });
    expect(marked[1]).toEqual({ kind: 'voice', text: 'I never do this, but hi', sec: 9 });
  });

  it('drops empty/action-only bubbles, dedupes repeats, and caps 6 bubbles / 2 media', () => {
    expect(parseSparkReply('   ')).toEqual([]);
    expect(parseSparkReply('*waves*')).toEqual([]);
    const many = JSON.stringify({
      messages: [
        { text: 'one' },
        { text: 'one' },
        { photo: { of: 'p1' } },
        { photo: { of: 'p2' } },
        { photo: { of: 'p3' } },
        { text: 'two' },
        { voice: { text: 'v', sec: 4 } },
        { text: 'three' },
        { text: 'four' },
        { text: 'five' },
      ],
    });
    const out = parseSparkReply(many);
    expect(out.length).toBeLessThanOrEqual(6);
    expect(out.filter((b) => b.kind !== 'text')).toHaveLength(2);
    // the voice note is dropped because two media bubbles already fill the media cap
    expect(out.map((b) => (b.kind === 'text' ? b.text : b.kind))).toEqual(['one', 'photo', 'photo', 'two', 'three', 'four']);
  });

  it('cleanSms strips speaker labels and markdown', () => {
    expect(cleanSms('Mirelle: *sighs* **fine**', 'Mirelle')).toBe('fine');
    expect(cleanSms('assistant: hello')).toBe('hello');
    expect(cleanSms('"quoted"')).toBe('quoted');
    expect(cleanSms('a'.repeat(500))).toHaveLength(500);
    expect(cleanSms('a'.repeat(1200)).length).toBeLessThanOrEqual(1000);
  });

  it('converts bubbles to chat messages and back into previews', () => {
    const t = bubbleToMessage({ kind: 'text', text: 'hi' }, 'assistant', 100);
    expect(t).toMatchObject({ role: 'assistant', content: 'hi', createdAt: 100 });
    const p = bubbleToMessage({ kind: 'photo', of: 'sea', caption: 'evening' }, 'user', 101);
    expect(p.sparkMedia).toEqual({ type: 'photo', of: 'sea', caption: 'evening' });
    expect(sparkPreviewText(p)).toBe('📷 evening');
    const v = bubbleToMessage({ kind: 'voice', text: 'hello there', sec: 7 }, 'assistant', 102);
    expect(v.sparkMedia).toEqual({ type: 'voice', text: 'hello there', sec: 7 });
    expect(sparkPreviewText(v)).toBe('🎤 Voice note · 0:07');
    expect(sparkPreviewText(undefined)).toBe('');
  });

  it('history prompts merge consecutive bubbles per side and describe media', () => {
    const msgs = [
      { id: '1', role: 'assistant' as const, content: 'hey', createdAt: 1 },
      { id: '2', role: 'assistant' as const, content: 'nice bio', createdAt: 2 },
      { id: '3', role: 'user' as const, content: 'thanks', createdAt: 3 },
      { id: '4', role: 'assistant' as const, content: '', createdAt: 4, sparkMedia: { type: 'photo' as const, of: 'coffee', caption: 'morning' } },
      { id: '5', role: 'assistant' as const, content: 'mm', createdAt: 5, sparkMedia: { type: 'voice' as const, text: 'listen', sec: 5 } },
    ];
    expect(sparkHistoryPrompts(msgs)).toEqual([
      { role: 'assistant', content: 'hey\nnice bio' },
      { role: 'user', content: 'thanks' },
      { role: 'assistant', content: '[photo: coffee — caption: morning]\n[voice note 5s: “listen”]' },
    ]);
  });

  it('computes unread badges and the Seen/Delivered receipt', () => {
    const base: Chat = { ...makeSparkChat({ id: 'c1', name: 'C' }, 1000), spark: { matchedAt: 1000, follows: 0, seenAt: 2000 } };
    const withMsgs: Chat = {
      ...base,
      messages: [
        { id: 'm1', role: 'user', content: 'yo', createdAt: 1500 },
        { id: 'm2', role: 'assistant', content: 'hey', createdAt: 2500 },
      ],
    };
    expect(unreadCount(withMsgs)).toBe(1);
    expect(sparkReadState(withMsgs)).toBe('seen');
    const seen: Chat = { ...withMsgs, spark: { ...base.spark!, seenAt: 3000 } };
    expect(unreadCount(seen)).toBe(0);
    const waiting: Chat = { ...withMsgs, messages: [withMsgs.messages[0], { id: 'm3', role: 'user', content: 'you there?', createdAt: 4000 }] };
    expect(sparkReadState(waiting)).toBe('delivered');
    expect(sparkReadState({ ...withMsgs, messages: [withMsgs.messages[0]] })).toBe('delivered');
    expect(sparkReadState(base)).toBeNull();
  });
});

describe('spark — prompt building', () => {
  const profile: DatingProfile = {
    age: 27,
    tagline: 'knight (recovering)',
    bio: 'Sworn to a dead king. Tips well.',
    interests: ['swordplay', 'books'],
    lookingFor: 'a soul worth crossing worlds for',
    skin: 'mirror',
  };

  it('builds a texting-only system prompt with card, profile, rules and JSON format', () => {
    const c = card({ name: 'Mirelle', description: 'A knight of the kingdom.', personality: 'dry and proud', tags: ['knight'] });
    const msgs = buildSparkMessages({ char: c, profile, persona, skin: 'mirror', mode: 'chat', history: [{ role: 'user', content: 'hey' }] });
    expect(msgs[0].role).toBe('system');
    const sys = msgs[0].content;
    expect(sys.startsWith('[Spark dating app — Looking Glass]')).toBe(true);
    expect(sys).toContain('You are Mirelle, texting Hakai on Looking Glass');
    expect(sys).toContain('A knight of the kingdom.');
    expect(sys).toContain('dry and proud');
    expect(sys).toContain('Headline: knight (recovering)');
    expect(sys).toContain('THEIR PROFILE');
    expect(sys).toContain('Name: Hakai');
    expect(sys).toContain('drifter with opinions');
    expect(sys).toContain('NEVER MET');
    expect(sys).toMatch(/texting app, NOT roleplay/i);
    expect(sys).toContain('NO narration, NO *asterisks*');
    expect(sys).toContain('{"messages":[{"text":"first bubble"}');
    expect(sys).toContain('"photo":{"of"');
    expect(sys).toContain('"voice":{"text"');
    expect(sys).toContain('Never speak for Hakai');
    expect(sys).not.toContain('{{char}}');
    expect(sys).not.toContain('{{user}}');
    expect(sys).toContain("Reply to Hakai's latest message(s)");
    expect(msgs[1]).toEqual({ role: 'user', content: 'hey' });
    expect(msgs).toHaveLength(2);
  });

  it('adds the first-message and follow-up instructions', () => {
    const c = card({ name: 'Mirelle' });
    const opener = buildSparkMessages({ char: c, profile, persona, skin: 'mirror', mode: 'opener', history: [] });
    expect(opener[0].content).toContain('You just matched and nobody has texted yet');
    expect(opener[0].content).toContain('Do not open with a bare "hey"');
    expect(opener[opener.length - 1].role).toBe('user');
    expect(opener[opener.length - 1].content).toContain('[new match on Looking Glass');

    const follow = buildSparkMessages({
      char: c, profile, persona, skin: 'mirror', mode: 'followup',
      history: [{ role: 'assistant', content: 'so… coffee or chaos?' }], followNumber: 2, maxFollows: 3, gap: '2 hours',
    });
    expect(follow[0].content).toContain('has not answered your last message for 2 hours');
    expect(follow[0].content).toContain('follow-up #2 of 3');
    expect(follow[0].content).toContain('Never guilt them');
    expect(follow[follow.length - 1].content).toContain('no reply from Hakai yet — 2 hours');
    expect(follow[1]).toEqual({ role: 'assistant', content: 'so… coffee or chaos?' });
  });

  it('generateSpark posts a non-streaming request on the active connection and parses bubbles', async () => {
    let seen: { stream: boolean; model: string; system: string; msgs: number } | null = null;
    const orig = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      seen = { stream: body.stream, model: body.model, system: body.messages[0].content, msgs: body.messages.length };
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '{"messages":[{"text":"hi 😏"},{"photo":{"of":"a lantern","caption":"night shift"}}]}' }, finish_reason: 'stop' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    try {
      const settings = {
        ...DEFAULT_SETTINGS,
        stream: true,
        connections: [{ ...DEFAULT_SETTINGS.connections[0], apiKey: 'k', model: 'chat-model' }],
      };
      const chat: Chat = { ...makeSparkChat({ id: 'char_m', name: 'Mirelle' }, 1), messages: [{ id: 'u1', role: 'user', content: 'hey', createdAt: 2 }] };
      const out = await generateSpark(settings, { char: card({ name: 'Mirelle' }), profile, persona, skin: 'mirror', mode: 'chat', chat });
      expect(seen).toMatchObject({ stream: false, model: 'chat-model', msgs: 2 });
      expect(seen!.system.startsWith('[Spark dating app')).toBe(true);
      expect(out).toEqual([
        { kind: 'text', text: 'hi 😏' },
        { kind: 'photo', of: 'a lantern', caption: 'night shift' },
      ]);
    } finally {
      globalThis.fetch = orig;
    }
  });

  it('throws when the model sends nothing usable', async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '   ' }, finish_reason: 'stop' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    try {
      const settings = { ...DEFAULT_SETTINGS, connections: [{ ...DEFAULT_SETTINGS.connections[0], apiKey: 'k', model: 'm' }] };
      const chat = makeSparkChat({ id: 'char_m', name: 'Mirelle' }, 1);
      await expect(generateSpark(settings, { char: card(), profile, persona, skin: 'mirror', mode: 'opener', chat })).rejects.toThrow();
    } finally {
      globalThis.fetch = orig;
    }
  });
});

describe('spark — fallbacks & small helpers', () => {
  it('always has a canned opener and follow-up', () => {
    const p: DatingProfile = { age: 25, tagline: '', bio: '', interests: ['books'], lookingFor: '', skin: 'spark' };
    for (let i = 0; i < 4; i++) {
      const o = fallbackOpener(p, 'Mirelle', i);
      expect(o.length).toBeGreaterThan(0);
      expect(o[0].kind).toBe('text');
    }
    expect(fallbackFollowUp(1)[0]).toMatchObject({ kind: 'text', text: 'hellooo 👀' });
    expect(fallbackFollowUp(2).length).toBe(2);
  });

  it('formats gaps, days, clocks, emojis and waveforms', () => {
    expect(gapText(30000)).toBe('a minute');
    expect(gapText(10 * 60000)).toBe('10 minutes');
    expect(gapText(60 * 60000)).toBe('an hour');
    expect(gapText(3 * 3600000)).toBe('3 hours');
    expect(gapText(26 * 3600000)).toBe('a day');
    const now = new Date(2026, 11, 29, 15, 0).getTime();
    expect(sparkDayLabel(now - 3600000, now)).toBe('Today');
    expect(sparkDayLabel(now - 26 * 3600000, now)).toBe('Yesterday');
    expect(photoEmoji('a sunset over the sea')).toBe('🌅');
    expect(photoEmoji('my cat asleep')).toBe('🐱');
    expect(photoEmoji('a blurry smudge')).toBe('📸');
    const wave = voiceWave('hello there', 20);
    expect(wave).toHaveLength(20);
    expect(wave.every((v) => v >= 0.25 && v <= 1.01)).toBe(true);
    expect(voiceWave('hello there', 20)).toEqual(wave);
  });
});


describe('spark — AI dating-profile writer', () => {
  const baseInput = {
    charName: 'Mirelle',
    description: 'A knight of the pale kingdom who hates oaths.',
    personality: 'dry and proud',
    scenario: 'A medieval kingdom in autumn.',
    tags: ['knight', 'kingdom'],
    skin: 'mirror' as const,
    mode: 'card' as const,
  };

  it('builds a profile-writer request with the card, the app skin and the idea hint', () => {
    const msgs = buildSparkProfileMessages({ ...baseInput, idea: 'make him funnier' });
    const sys = msgs[0].content;
    expect(sys.startsWith('[Spark profile writer — Looking Glass]')).toBe(true);
    expect(sys).toContain('MODE: card');
    expect(sys).toContain('Write the dating profile for Mirelle');
    expect(sys).toContain('A knight of the pale kingdom who hates oaths.');
    expect(sys).toContain('dry and proud');
    expect(sys).toContain('Tags: knight, kingdom');
    expect(sys).toContain('"tagline"');
    expect(sys).toContain('"lookingFor"');
    expect(msgs[1].role).toBe('user');
    expect(msgs[1].content).toContain('Idea from me: make him funnier');
    expect(msgs[1].content).toContain("Write Mirelle's dating profile now as JSON.");
    expect(buildSparkProfileMessages(baseInput)[1].content).toContain('(none — surprise me)');
  });

  it('builds a persona-mode request for the user profile', () => {
    const msgs = buildSparkProfileMessages({
      charName: 'Me', description: 'A tired traveller who draws maps.', personality: '', scenario: '', tags: [],
      skin: 'spark', mode: 'persona', userName: 'Hakai',
    });
    expect(msgs[0].content).toContain('MODE: persona');
    expect(msgs[0].content).toContain('Write the dating profile for a real person using Spark: Hakai');
    expect(msgs[0].content).toContain('About Hakai: A tired traveller who draws maps.');
    expect(msgs[1].content).toContain("Write Hakai's dating profile now as JSON.");
    const empty = buildSparkProfileMessages({ ...baseInput, mode: 'persona', userName: '', description: '' });
    expect(empty[0].content).toContain('no description given');
  });

  it('parses and sanitises the model draft', () => {
    const fenced =
      '```json\n{"age":"27","headline":"*knight (recovering)*","bio":"Sworn to a dead queen. **Excellent** at brooding; ' +
      'b'.repeat(400) + '","interests":"swordplay, books, swordplay, , ale, horses, rain, gardens","lookingFor":"someone who keeps up"}\n```';
    const d = parseSparkProfileDraft(fenced);
    expect(d.age).toBe(27);
    expect(d.tagline).toBe('knight (recovering)');
    expect(d.bio.startsWith('Sworn to a dead queen. Excellent at brooding')).toBe(true);
    expect(d.bio.length).toBeGreaterThan(300); // bios can be long now
    expect(d.bio.length).toBeLessThanOrEqual(600);
    expect(d.interests).toEqual(['swordplay', 'books', 'ale', 'horses', 'rain', 'gardens']);
    expect(d.lookingFor).toBe('someone who keeps up');
    expect(d.hidden).toBe('');
    const withHidden = parseSparkProfileDraft('{"bio":"hi","hidden":"**Secret**: haunted by the war."}');
    expect(withHidden.hidden).toBe('Secret: haunted by the war.');
    const huge = parseSparkProfileDraft(JSON.stringify({ bio: 'bio '.repeat(200), hidden: 'h '.repeat(500) }));
    expect(huge.bio.length).toBeLessThanOrEqual(600);
    expect(huge.hidden.length).toBeLessThanOrEqual(600);
    const young = parseSparkProfileDraft('{"age":15,"bio":"hi"}');
    expect(young.age).toBeNull();
    expect(young.tagline).toBe('');
    expect(() => parseSparkProfileDraft('no json here')).toThrow(/usable profile/);
    expect(() => parseSparkProfileDraft('{"age":30,"tagline":"","interests":[]}')).toThrow(/empty profile/);
  });

  it('generateSparkProfile posts a non-streaming request and returns the draft', async () => {
    let seen: { stream: boolean; model: string; system: string; lastUser: string } | null = null;
    const orig = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      seen = {
        stream: body.stream,
        model: body.model,
        system: body.messages[0].content,
        lastUser: body.messages[1].content,
      };
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"age":31,"tagline":"knight (recovering)","bio":"b","interests":["a","b"],"lookingFor":"c"}' }, finish_reason: 'stop' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    try {
      const settings = {
        ...DEFAULT_SETTINGS,
        stream: true,
        connections: [{ ...DEFAULT_SETTINGS.connections[0], apiKey: 'k', model: 'writer-model' }],
      };
      const d = await generateSparkProfile(settings, { ...baseInput, idea: 'mention the dragon' });
      expect(seen).toMatchObject({ stream: false, model: 'writer-model' });
      expect(seen!.system.startsWith('[Spark profile writer')).toBe(true);
      expect(seen!.lastUser).toContain('mention the dragon');
      expect(d).toEqual({ age: 31, tagline: 'knight (recovering)', bio: 'b', interests: ['a', 'b'], lookingFor: 'c', hidden: '' });
    } finally {
      globalThis.fetch = orig;
    }
  });
});


describe('spark — burst variety (random message counts)', () => {
  const msg = (role: 'user' | 'assistant', content: string, ts: number): ChatMessage => ({ id: `m${ts}`, role, content, createdAt: ts });

  it('classifies the last turn so the next burst differs', () => {
    expect(sparkLastBurst([msg('user', 'hi', 1)])).toBeNull();
    expect(sparkLastBurst([msg('assistant', 'hey', 1)])).toBe('single');
    expect(sparkLastBurst([msg('assistant', '😏', 1)])).toBe('emoji');
    expect(sparkLastBurst([msg('assistant', 'x'.repeat(300), 1)])).toBe('long');
    expect(sparkLastBurst([msg('assistant', 'a', 1), msg('assistant', 'b', 2)])).toBe('pair');
    expect(sparkLastBurst([msg('assistant', 'a', 1), msg('assistant', 'b', 2), msg('assistant', 'c', 3), msg('assistant', 'd', 4)])).toBe('burst');
    // a media bubble is not a text bubble
    expect(sparkLastBurst([{ id: 'p', role: 'assistant', content: 'cap', createdAt: 1, sparkMedia: { type: 'photo', of: 'sea' } }])).toBe('single');
  });

  it('picks a random style and never repeats the previous shape', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const b = pickSparkBurst([], () => i / 20);
      expect(SPARK_BURSTS).toContain(b);
      seen.add(b);
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
    const pairTurn = [msg('assistant', 'a', 1), msg('assistant', 'b', 2)];
    for (const r of [0, 0.2, 0.4, 0.6, 0.8, 0.99]) {
      expect(pickSparkBurst(pairTurn, () => r)).not.toBe('pair');
    }
    const burstTurn = [1, 2, 3, 4, 5].map((t) => msg('assistant', `b${t}`, t));
    expect(pickSparkBurst(burstTurn, () => 0.5)).not.toBe('burst');
  });

  it('instructions describe each style and land in the prompt', () => {
    expect(sparkBurstInstruction('emoji')).toContain('BURST STYLE: emoji');
    expect(sparkBurstInstruction('long')).toContain('300–650');
    expect(sparkBurstInstruction('burst')).toContain('4–6');
    const c = card({ name: 'Mirelle' });
    const p: DatingProfile = { age: 27, tagline: '', bio: '', interests: [], lookingFor: '', skin: 'spark' };
    const base = buildSparkMessages({ char: c, profile: p, persona, skin: 'spark', mode: 'chat', history: [{ role: 'user', content: 'hey' }] });
    expect(base[0].content).not.toContain('BURST STYLE');
    const withBurst = buildSparkMessages({ char: c, profile: p, persona, skin: 'spark', mode: 'chat', history: [], burst: 'long' });
    expect(withBurst[0].content).toContain("THIS TURN'S TEXTING STYLE");
    expect(withBurst[0].content).toContain('BURST STYLE: long');
    expect(withBurst[0].content).toContain('300–650 characters');
  });

  it('parses a single long message and up to six bubbles', () => {
    const long = 'word '.repeat(140).trim();
    const out = parseSparkReply(JSON.stringify({ messages: [{ text: long }] }));
    expect(out).toHaveLength(1);
    expect(out[0].kind === 'text' && out[0].text.length).toBeGreaterThan(500);
    const six = parseSparkReply(JSON.stringify({ messages: ['a', 'b', 'c', 'd', 'e', 'f'].map((t) => ({ text: t })) }));
    expect(six).toHaveLength(6);
    const emoji = parseSparkReply('{"messages":[{"text":"😏"}]}');
    expect(emoji).toEqual([{ kind: 'text', text: '😏' }]);
  });
});

describe('spark — hidden match status', () => {
  const baseStatus = () => ({
    interest: 55,
    trust: 48,
    mood: 'curious',
    stage: 'chatting' as const,
    redFlags: [],
    notes: 'Seems interesting.',
    updatedAt: 1,
    source: 'seed' as const,
  });

  it('derives stages and bands', () => {
    expect(sparkStageFrom(50, 50, 0)).toBe('matched');
    expect(sparkStageFrom(20, 50, 3)).toBe('cooling');
    expect(sparkStageFrom(40, 30, 3)).toBe('chatting');
    expect(sparkStageFrom(60, 50, 3)).toBe('flirting');
    expect(sparkStageFrom(72, 62, 3)).toBe('crushing');
    expect(sparkStageFrom(90, 85, 3)).toBe('smitten');
    expect(SPARK_STAGE_LABEL.smitten).toBe('Smitten');
    expect(statusBand(10)).toBe('barely there');
    expect(statusBand(90)).toBe('head over heels');
  });

  it('seeds a stable starting status and prefers the stored one', () => {
    const p: DatingProfile = { age: 27, tagline: '', bio: '', interests: ['books'], lookingFor: '', skin: 'spark' };
    const a = seedSparkStatus('char_x', p, persona);
    const b = seedSparkStatus('char_x', p, persona);
    expect(a.interest).toBe(b.interest);
    expect(a.interest).toBeGreaterThanOrEqual(50);
    expect(a.interest).toBeLessThanOrEqual(64);
    expect(a.trust).toBeGreaterThanOrEqual(42);
    expect(a.trust).toBeLessThanOrEqual(57);
    expect(a.source).toBe('seed');
    expect(a.stage).toBe('matched');
    expect(a.notes).toContain('Just matched');
    const chat = makeSparkChat({ id: 'char_x', name: 'X' }, 1);
    const stored = { ...a, interest: 77, notes: 'stored note', source: 'ai' as const };
    chat.spark = { ...chat.spark!, status: stored };
    expect(effectiveSparkStatus(chat, 'char_x', p, persona).notes).toBe('stored note');
  });

  it('builds the hidden status block and injects it into the Spark prompt', () => {
    const st = { ...baseStatus(), interest: 68, trust: 41, mood: 'amused', redFlags: ['ignored my question about her cat'], notes: 'Funny, but a little careless.' };
    const block = sparkStatusBlock(st, 'Mirelle', 'Hakai');
    expect(block).toContain("[Hidden status — Mirelle's private read on Hakai");
    expect(block).toContain('Interest in Hakai: 68/100 (clearly into it)');
    expect(block).toContain('Trust: 41/100 (cool and guarded)');
    expect(block).toContain('Mood: amused');
    expect(block).toContain('Red flags noticed: ignored my question about her cat');
    expect(block).toContain('What Mirelle secretly thinks: Funny, but a little careless.');
    expect(block).toContain('81–100');
    expect(block).toContain('never mention these numbers');
    const c = card({ name: 'Mirelle' });
    const p: DatingProfile = { age: 27, tagline: '', bio: '', interests: [], lookingFor: '', skin: 'spark' };
    const msgs = buildSparkMessages({ char: c, profile: p, persona, skin: 'spark', mode: 'chat', history: [], status: st, distance: '3 km away' });
    expect(msgs[0].content).toContain('[Hidden status — Mirelle');
    expect(msgs[0].content).toContain('Distance shown: 3 km away');
    expect(msgs[0].content).toContain('Red flags noticed: ignored my question about her cat');
  });

  it('builds the tracker request with macros resolved and the JSON schema', () => {
    const [sys, user] = buildSparkStatusMessages({
      charName: 'Mirelle', userName: 'Hakai', status: baseStatus(),
      transcript: 'Hakai: hey 😏\nMirelle: you have my attention',
      statusPrompt: 'Track {{char}} vs {{user}}.',
    });
    expect(sys.content.startsWith('[Spark status tracker]')).toBe(true);
    expect(sys.content).toContain('Track Mirelle vs Hakai.');
    expect(sys.content).not.toContain('{{char}}');
    expect(sys.content).toContain('CURRENT STATUS: interest 55/100, trust 48/100, mood "curious"');
    expect(sys.content).toContain('Previous secret note: Seems interesting.');
    expect(sys.content).toContain('"redFlags"');
    expect(user.content).toContain('"Hakai" is the user, "Mirelle" is the character');
    expect(user.content).toContain('Hakai: hey 😏');
    const [sysDefault] = buildSparkStatusMessages({ charName: 'Mirelle', userName: 'Hakai', status: baseStatus(), transcript: '' });
    expect(sysDefault.content).toContain('You are the hidden status tracker');
    expect(sysDefault.content).toContain('Mirelle');
    expect(DEFAULT_SPARK_STATUS_PROMPT).toContain('{{user}}');
  });

  it('parses status updates, clamps moves and merges red flags', () => {
    const prev = baseStatus();
    const raw = '```json\n{"interest":90,"trust":90,"mood":"**Amused**","redFlags":["rude message","Rude message","none"],"notes":"  Actually funny.  "}\n```';
    const next = parseSparkStatusUpdate(raw, prev, 4);
    expect(next.interest).toBe(63); // 55 + 8 max
    expect(next.trust).toBe(54); // 48 + 6 max
    expect(next.mood).toBe('Amused');
    expect(next.redFlags).toEqual(['rude message']);
    expect(next.notes).toBe('Actually funny.');
    expect(next.source).toBe('ai');
    expect(next.stage).toBe(sparkStageFrom(63, 54, 4));
    const low = parseSparkStatusUpdate('{"interest":0,"trust":0,"mood":"","redFlags":[],"notes":""}', { ...prev, redFlags: ['old flag'] }, 9);
    expect(low.interest).toBe(45); // -10 max
    expect(low.trust).toBe(40); // -8 max
    expect(low.redFlags).toEqual(['old flag']); // cumulative, model [] does not erase
    expect(low.mood).toBe('curious');
    expect(low.notes).toBe('Seems interesting.');
    expect(() => parseSparkStatusUpdate('nope', prev, 1)).toThrow();
    expect(() => parseSparkStatusUpdate('{"mood":"x"}', prev, 1)).toThrow(/no numbers/);
  });

  it('falls back to code heuristics when the model fails', () => {
    const prev = baseStatus();
    expect(fallbackStatusUpdate(prev, 'are you free tonight?', 2)).toMatchObject({ interest: 57, trust: 48, source: 'code', mood: 'curious' });
    expect(fallbackStatusUpdate(prev, '😏', 2)).toMatchObject({ interest: 54, trust: 49, mood: 'curious' });
    expect(fallbackStatusUpdate(prev, 'k', 2)).toMatchObject({ interest: 53 });
    const long = fallbackStatusUpdate(prev, 'I keep thinking about what you said at the market yesterday and I cannot sleep', 2);
    expect(long.interest).toBe(56);
    expect(long.trust).toBe(50);
  });

  it('formats the transcript for the tracker', () => {
    const msgs: ChatMessage[] = [
      { id: 'u1', role: 'user', content: 'hey there', createdAt: 1 },
      { id: 'a1', role: 'assistant', content: '', createdAt: 2, sparkMedia: { type: 'photo', of: 'coffee', caption: 'morning' } },
      { id: 'a2', role: 'assistant', content: 'so what are you up to', createdAt: 3 },
      { id: 'u2', role: 'user', content: '', createdAt: 4, sparkMedia: { type: 'voice', text: 'nothing much', sec: 4 } },
    ];
    expect(sparkTranscript(msgs, 'Mirelle', 'Hakai')).toBe(
      'Hakai: hey there\nMirelle: [photo: coffee — morning]\nMirelle: so what are you up to\nHakai: [voice note 4s: “nothing much”]',
    );
  });

  it('generateSparkStatus runs on the sparkStatus route and parses the update', async () => {
    let seen: { stream: boolean; model: string; system: string } | null = null;
    const orig = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      seen = { stream: body.stream, model: body.model, system: body.messages[0].content };
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '{"interest":61,"trust":50,"mood":"flustered","redFlags":[],"notes":"Wait, they are kind of sweet."}' }, finish_reason: 'stop' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    try {
      const settings = {
        ...DEFAULT_SETTINGS,
        stream: true,
        connections: [{ ...DEFAULT_SETTINGS.connections[0], apiKey: 'k', model: 'chat-model' }],
        taskRoutes: { ...DEFAULT_SETTINGS.taskRoutes, sparkStatus: { connectionId: null, model: 'status-mini' } },
      };
      const out = await generateSparkStatus(
        settings,
        { charName: 'Mirelle', userName: 'Hakai', status: baseStatus(), transcript: 'Hakai: you look nice\nMirelle: thanks' },
        baseStatus(),
        3,
      );
      expect(seen).toMatchObject({ stream: false, model: 'status-mini' });
      expect(seen!.system.startsWith('[Spark status tracker]')).toBe(true);
      expect(out).toMatchObject({ interest: 61, trust: 50, mood: 'flustered', notes: 'Wait, they are kind of sweet.' });
    } finally {
      globalThis.fetch = orig;
    }
  });
});


describe('spark — auto AI profile at match, hidden facts & typo tolerance', () => {
  it('keeps hidden facts on the stored profile but never on the public sheet text', () => {
    const normalized = normalizeDatingProfile({ age: 31, bio: 'public bio', hidden: '  secret past  ' });
    expect(normalized).toMatchObject({ bio: 'public bio', hidden: 'secret past' });
    expect(normalizeDatingProfile({ hidden: 'only a secret' })).toMatchObject({ hidden: 'only a secret' });
    const c = card({
      name: 'Ser Aldric',
      dating: { age: 31, tagline: 'knight', bio: 'public bio', interests: ['swords'], lookingFor: 'someone', skin: 'mirror', hidden: 'secret past' },
    });
    const p = deriveProfile(c);
    expect(p.bio).toBe('public bio');
    expect(p.hidden).toBe('secret past');
    const card2 = normalizeCard({ name: 'X', dating: { bio: 'b', hidden: 'h' } });
    expect(card2.dating?.hidden).toBe('h');
  });

  it('profile-writer prompt covers full card material, long bios and hidden facts', () => {
    const msgs = buildSparkProfileMessages({
      ...{
        charName: 'Mirelle',
        description: 'A knight of the pale kingdom who hates oaths.',
        personality: 'dry and proud',
        scenario: 'A medieval kingdom in autumn.',
        tags: ['knight', 'kingdom'],
        skin: 'mirror' as const,
        mode: 'card' as const,
      },
      firstMes: '*She looks up from the fire.* “You are late.”',
      mesExample: '<START>\n{{user}}: hi\n{{char}}: *snorts*',
      systemPrompt: 'Stay stern and dry.',
      lorebook: 'Oath: bound to the dead queen.',
    });
    const sys = msgs[0].content;
    expect(sys).toContain('"hidden"');
    expect(sys).toContain('up to ~520 characters');
    expect(sys).toContain('NOT shown on the dating profile');
    expect(sys).toContain('Their opening message on the card');
    expect(sys).toContain('You are late.');
    expect(sys).toContain('Example dialogue');
    expect(sys).toContain('Stay stern and dry.');
    expect(sys).toContain('Lore / world notes');
    expect(sys).toContain('Oath: bound to the dead queen.');
    // blank optional fields don't leave piles of empty lines in the system prompt
    expect(sys).not.toContain('\n\n\n');
    const bare = buildSparkProfileMessages({
      charName: 'Mirelle',
      description: 'd',
      personality: 'p',
      scenario: 's',
      tags: ['knight'],
      skin: 'mirror',
      mode: 'card',
    });
    expect(bare[0].content).not.toContain('Their opening message on the card');
  });

  it('Spark chat prompt gets hidden facts and tells the model to ignore typos / bad grammar', () => {
    const c = card({ name: 'Ser Aldric' });
    const p: DatingProfile = {
      age: 31,
      tagline: 'knight',
      bio: 'public bio',
      interests: ['swords'],
      lookingFor: 'someone',
      skin: 'mirror',
      hidden: 'Quietly plotting to leave the order; keeps a crown in his saddlebag.',
    };
    const msgs = buildSparkMessages({ char: c, profile: p, persona, skin: 'mirror', mode: 'chat', history: [{ role: 'user', content: 'hi' }] });
    const sys = msgs[0].content;
    expect(sys).toContain('HIDDEN FROM YOUR PROFILE');
    expect(sys).toContain('keeps a crown in his saddlebag');
    expect(sys).toContain('let them come out gradually as trust grows');
    expect(sys).toContain('Typos, bad grammar, odd punctuation');
    expect(sys).toContain('never mention, correct or joke about spelling');
    expect(sys).toContain('reply to what they clearly meant');
    const noHidden = buildSparkMessages({ char: c, profile: { ...p, hidden: undefined }, persona, skin: 'mirror', mode: 'chat', history: [] });
    expect(noHidden[0].content).not.toContain('HIDDEN FROM YOUR PROFILE');
    expect(DEFAULT_SPARK_STATUS_PROMPT).toContain('typos, spelling, autocorrect failures and bad grammar');
  });
});
