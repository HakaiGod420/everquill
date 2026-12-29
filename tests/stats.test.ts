import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RPG,
  DEFAULT_RPG_FIELDS,
  DEFAULT_RPG_PROMPT,
  DEFAULT_TRACKER,
  DEFAULT_TRACKER_FIELDS,
  DEFAULT_TRACKER_PROMPT,
  LEGACY_STATS_PROMPTS,
  buildStatsUpdateMessages,
  coerceTrackValue,
  fieldBounds,
  formatTrackValue,
  meterFill,
  normalizeClock,
  parseStatsUpdate,
  statsBlock,
  statsTranscript,
  trackValue,
} from '../src/lib/stats';
import { buildPrompt } from '../src/lib/prompt';
import { mergeStatsConfig } from '../src/store/settings';
import { DEFAULT_SETTINGS, builtinPresets, getPreset } from '../src/lib/presets';
import { blankCharacter } from '../src/lib/card';
import type { Character, ChatMessage, TrackField } from '../src/types';

const byId = (fields: TrackField[], id: string): TrackField => {
  const f = fields.find((x) => x.id === id);
  if (!f) throw new Error(`no field ${id}`);
  return f;
};

describe('stats defaults', () => {
  it('RPG stats ship with meters (Love/Lust/Trust/Affection) and text fields, all off by default', () => {
    expect(DEFAULT_RPG.enabled).toBe(false);
    expect(DEFAULT_RPG.auto).toBe(true);
    const love = byId(DEFAULT_RPG_FIELDS, 'love');
    expect(love).toMatchObject({ label: 'Love', kind: 'meter', min: 0, max: 100, icon: 'heart' });
    expect(byId(DEFAULT_RPG_FIELDS, 'lust').kind).toBe('meter');
    expect(byId(DEFAULT_RPG_FIELDS, 'mood').kind).toBe('text');
  });

  it('Chat tracker ships with time/date/weather/location/money/pregnancy', () => {
    expect(DEFAULT_TRACKER.enabled).toBe(false);
    const ids = DEFAULT_TRACKER_FIELDS.map((f) => f.id);
    expect(ids).toEqual(expect.arrayContaining(['time', 'date', 'weather', 'location', 'money', 'pregnancy']));
    expect(byId(DEFAULT_TRACKER_FIELDS, 'money')).toMatchObject({ kind: 'number', unit: '$', value: 50 });
    expect(byId(DEFAULT_TRACKER_FIELDS, 'pregnancy').kind).toBe('text');
  });
});

describe('track values', () => {
  const love = byId(DEFAULT_RPG_FIELDS, 'love');
  const money = byId(DEFAULT_TRACKER_FIELDS, 'money');
  const weather = byId(DEFAULT_TRACKER_FIELDS, 'weather');

  it('falls back to the field default when the chat has no value yet', () => {
    expect(trackValue(love)).toBe(20);
    expect(trackValue(love, {})).toBe(20);
    expect(trackValue(love, { love: 55 })).toBe(55);
  });

  it('coerces and clamps: meters 0..max, numbers parsed from strings, text trimmed, bools from words', () => {
    expect(coerceTrackValue(love, 250)).toBe(100);
    expect(coerceTrackValue(love, -5)).toBe(0);
    expect(coerceTrackValue(love, 42.6)).toBe(43);
    expect(coerceTrackValue(money, '$1,200')).toBe(1200);
    expect(coerceTrackValue(money, 'abc')).toBeUndefined();
    expect(coerceTrackValue(weather, '  heavy   rain ')).toBe('heavy rain');
    expect(coerceTrackValue({ ...weather, kind: 'bool', value: false }, 'yes')).toBe(true);
    expect(coerceTrackValue({ ...weather, kind: 'bool', value: false }, 'no')).toBe(false);
    expect(coerceTrackValue(weather, undefined)).toBeUndefined();
  });

  it('formats values for the HUD and the prompt', () => {
    expect(formatTrackValue(love, 35)).toBe('35');
    expect(formatTrackValue(money, 1200)).toBe('$1200');
    expect(formatTrackValue({ ...money, unit: '€' }, 5)).toBe('€5');
    expect(formatTrackValue({ ...money, unit: ' kg' }, 2.5)).toBe('2.5 kg');
    expect(formatTrackValue(weather, '  clear ')).toBe('clear');
    expect(formatTrackValue(weather, '')).toBe('—');
    expect(formatTrackValue({ ...weather, kind: 'bool', value: true }, false)).toBe('No');
  });

  it('meterFill maps the bounds to 0..100', () => {
    expect(meterFill(love, 0)).toBe(0);
    expect(meterFill(love, 50)).toBe(50);
    expect(meterFill(love, 100)).toBe(100);
    expect(meterFill({ ...love, min: 20, max: 60 }, 40)).toBe(50);
    expect(fieldBounds({ ...love, min: 80, max: 20 })).toEqual({ min: 80, max: 81 });
  });
});

describe('prompt injection blocks', () => {
  it('returns nothing while the extension is off', () => {
    expect(statsBlock('rpg', { ...DEFAULT_RPG, enabled: false }, { love: 70 }, 'Liana', 'Jack')).toBe('');
    expect(statsBlock('tracker', undefined, undefined, 'Liana', 'Jack')).toBe('');
  });

  it('formats the RPG block with current values and “never mention the numbers”', () => {
    const block = statsBlock('rpg', { ...DEFAULT_RPG, enabled: true }, { love: 75, mood: 'flustered' }, 'Liana', 'Jack');
    expect(block).toContain('[RPG stats');
    expect(block).toContain('how Liana feels toward Jack');
    expect(block).toContain('- Love: 75');
    expect(block).toContain('- Lust: 10'); // default
    expect(block).toContain('- Mood: flustered');
    expect(block).toContain('never mention the numbers');
  });

  it('formats the tracker block with facts and units', () => {
    const block = statsBlock('tracker', { ...DEFAULT_TRACKER, enabled: true }, { money: 340, weather: 'heavy rain' }, 'Liana', 'Jack');
    expect(block).toContain('[Tracker');
    expect(block).toContain('- Money: $340');
    expect(block).toContain('- Weather: heavy rain');
    expect(block).toContain('- Location: where the scene opens');
    expect(block).toContain('Keep the story consistent');
  });

  it('buildPrompt injects tracker then rpg at depth 0, before the voice check and tail instruction', () => {
    const char: Character = { ...blankCharacter(), name: 'Liana', firstMes: 'Hello.' };
    const settings = { ...DEFAULT_SETTINGS, userName: 'Jack', presets: builtinPresets() };
    const built = buildPrompt({
      char,
      history: [{ role: 'assistant', content: 'Hello.' }],
      settings,
      preset: getPreset(settings),
      tailSystem: 'TAIL INSTRUCTION',
      state: {
        tracker: statsBlock('tracker', { ...DEFAULT_TRACKER, enabled: true }, { location: 'the shop' }, 'Liana', 'Jack'),
        rpg: statsBlock('rpg', { ...DEFAULT_RPG, enabled: true }, { love: 42 }, 'Liana', 'Jack'),
      },
    });
    const contents = built.messages.map((m) => m.content);
    const trackerAt = contents.findIndex((c) => c.startsWith('[Tracker'));
    const rpgAt = contents.findIndex((c) => c.startsWith('[RPG stats'));
    const voiceAt = contents.findIndex((c) => c.startsWith('[Voice check]'));
    const tailAt = contents.findIndex((c) => c === 'TAIL INSTRUCTION');
    expect(trackerAt).toBeGreaterThan(-1);
    expect(rpgAt).toBeGreaterThan(trackerAt);
    expect(voiceAt).toBeGreaterThan(rpgAt);
    expect(tailAt).toBeGreaterThan(voiceAt);
    expect(contents[rpgAt]).toContain('- Love: 42');
    expect(contents[trackerAt]).toContain('- Location: the shop');
  });

  it('leaves the prompt untouched when no state is passed', () => {
    const char: Character = { ...blankCharacter(), name: 'Liana', firstMes: 'Hello.' };
    const settings = { ...DEFAULT_SETTINGS, userName: 'Jack', presets: builtinPresets() };
    const built = buildPrompt({ char, history: [{ role: 'assistant', content: 'Hello.' }], settings, preset: getPreset(settings) });
    expect(built.messages.some((m) => m.content.startsWith('[Tracker') || m.content.startsWith('[RPG stats'))).toBe(false);
  });
});

describe('updater request + parsing', () => {
  const cfg = { ...DEFAULT_TRACKER, enabled: true };
  const fields = DEFAULT_TRACKER_FIELDS;

  it('builds a JSON-only request with field ids, current values and macros resolved', () => {
    const [sys, user] = buildStatsUpdateMessages({
      kind: 'tracker',
      cfg: { ...cfg, prompt: 'Keep {{char}} and {{user}} straight.' },
      values: { money: 120, location: 'the shop' },
      transcript: 'Liana: We close at eight.\nJack: I hand her $20.',
      charName: 'Liana',
      userName: 'Jack',
    });
    expect(sys.role).toBe('system');
    expect(sys.content).toContain('Keep Liana and Jack straight.');
    expect(sys.content).toContain('"money" — Money');
    expect(sys.content).toContain('current: 120');
    expect(sys.content).toContain('"location" — Location');
    expect(sys.content).toContain('current: "the shop"');
    expect(sys.content).toContain('Reply with ONLY a JSON object like {"values"');
    expect(user.role).toBe('user');
    expect(user.content).toContain('I hand her $20.');
    expect(user.content).toContain('"money":120');
  });

  it('parses {"values": {...}} (with fences / prose) and keeps unchanged fields', () => {
    const out = parseStatsUpdate(
      '```json\n{"values": {"money": 100, "location": "railway station", "weather": "snow"}}\n```',
      fields,
      { money: 120, location: 'the shop', weather: 'clear' },
    );
    expect(out.values.money).toBe(100);
    expect(out.values.location).toBe('railway station');
    expect(out.values.weather).toBe('snow');
    expect(out.values.time).toBe('20:00'); // untouched default
    expect(out.changed.sort()).toEqual(['location', 'money', 'weather']);
  });

  it('accepts a bare object, ignores unknown ids and clamps out-of-range values', () => {
    const out = parseStatsUpdate('Sure! {"love": 999, "unknown": 5}', DEFAULT_RPG_FIELDS, { love: 20 });
    expect(out.values.love).toBe(100);
    expect(out.values.lust).toBe(10);
    expect('unknown' in out.values).toBe(false);
    expect(out.changed).toEqual(['love']);
  });

  it('returns the current values unchanged when the answer is not JSON', () => {
    const out = parseStatsUpdate('I could not update this.', fields, { money: 77 });
    expect(out.values.money).toBe(77);
    expect(out.changed).toEqual([]);
  });

  it('statsTranscript takes the newest visible turns and names the speakers', () => {
    const msgs: ChatMessage[] = [
      { id: '1', role: 'assistant', content: 'Greeting', createdAt: 1 },
      { id: '2', role: 'system', content: 'hidden system', createdAt: 2 },
      { id: '3', role: 'user', content: 'Hello there', createdAt: 3 },
      { id: '4', role: 'assistant', content: 'Pending…', pending: true, createdAt: 4 },
      { id: '5', role: 'assistant', content: 'We close at eight.', createdAt: 5 },
    ];
    const t = statsTranscript(msgs, 'Liana', 'Jack', 2);
    expect(t).toBe('Jack: Hello there\n\nLiana: We close at eight.');
  });
});

describe('stats move in both directions', () => {
  it('applies decreases as well as increases (absolute new values)', () => {
    const out = parseStatsUpdate('{"values": {"love": 8, "trust": 45}}', DEFAULT_RPG_FIELDS, { love: 20, trust: 30 });
    expect(out.values.love).toBe(8);
    expect(out.values.trust).toBe(45);
    expect(out.changed.sort()).toEqual(['love', 'trust']);
    // unchanged fields are left alone
    expect(out.values.lust).toBe(10);
  });

  it('reads a negative answer for a zero-based field as a relative change', () => {
    const love = parseStatsUpdate('{"values": {"love": -8}}', DEFAULT_RPG_FIELDS, { love: 60 });
    expect(love.values.love).toBe(52);
    expect(love.changed).toEqual(['love']);
    const money = parseStatsUpdate('{"values": {"money": "-25"}}', DEFAULT_TRACKER_FIELDS, { money: 100 });
    expect(money.values.money).toBe(75);
    // never below the minimum
    expect(parseStatsUpdate('{"values": {"love": -999}}', DEFAULT_RPG_FIELDS, { love: 30 }).values.love).toBe(0);
    expect(parseStatsUpdate('{"values": {"money": -500}}', DEFAULT_TRACKER_FIELDS, { money: 40 }).values.money).toBe(0);
  });

  it('does not treat a negative absolute value as a delta when the field range allows negatives', () => {
    const temp: TrackField = {
      id: 'temp',
      label: 'Temperature',
      icon: 'sun',
      color: '#f59e0b',
      kind: 'number',
      value: 10,
      min: -50,
      max: 60,
    };
    expect(parseStatsUpdate('{"values": {"temp": -12}}', [temp], { temp: 10 }).values.temp).toBe(-12);
  });

  it('an older default prompt stored in settings is replaced by the current default (hand-edited ones stay)', () => {
    const legacy = mergeStatsConfig(DEFAULT_RPG, undefined, { prompt: LEGACY_STATS_PROMPTS[0], enabled: true });
    expect(legacy.prompt).toBe(DEFAULT_RPG_PROMPT);
    expect(legacy.enabled).toBe(true);
    const custom = mergeStatsConfig(DEFAULT_RPG, undefined, { prompt: 'My own rules.' });
    expect(custom.prompt).toBe('My own rules.');
  });

  it('the default tracker time field is a 24-hour clock', () => {
    const time = byId(DEFAULT_TRACKER_FIELDS, 'time');
    expect(time).toMatchObject({ kind: 'time', value: '20:00' });
    expect(DEFAULT_TRACKER_PROMPT).toMatch(/24-hour clock/);
    expect(DEFAULT_TRACKER_PROMPT).toContain('HH:MM');
    // every legacy prompt entry is non-empty and the current tracker default is not legacy
    for (const p of LEGACY_STATS_PROMPTS) expect(p.trim().length).toBeGreaterThan(0);
    expect(LEGACY_STATS_PROMPTS).not.toContain(DEFAULT_TRACKER_PROMPT);
  });

  it('normalizes clock-like input into HH:MM and rejects nonsense', () => {
    expect(normalizeClock('21:45')).toBe('21:45');
    expect(normalizeClock('9:05')).toBe('09:05');
    expect(normalizeClock('21.30')).toBe('21:30');
    expect(normalizeClock('21h30')).toBe('21:30');
    expect(normalizeClock('2145')).toBe('21:45');
    expect(normalizeClock('930')).toBe('09:30');
    expect(normalizeClock('7')).toBe('07:00');
    expect(normalizeClock(21)).toBe('21:00');
    expect(normalizeClock(21.5)).toBe('21:30');
    expect(normalizeClock(2130)).toBe('21:30');
    expect(normalizeClock('9:30 pm')).toBe('21:30');
    expect(normalizeClock('12:00 am')).toBe('00:00');
    expect(normalizeClock('12:15 pm')).toBe('12:15');
    expect(normalizeClock('late evening')).toBe('22:00');
    expect(normalizeClock('around noon')).toBe('12:00');
    expect(normalizeClock('at 21:45 sharp')).toBe('21:45');
    expect(normalizeClock('midnight')).toBe('00:00');
    // out of range / not a time
    expect(normalizeClock('25:00')).toBeUndefined();
    expect(normalizeClock('21:75')).toBeUndefined();
    expect(normalizeClock('banana')).toBeUndefined();
    expect(normalizeClock('')).toBeUndefined();
  });

  it('coerces and formats time fields as HH:MM (24h)', () => {
    const time = byId(DEFAULT_TRACKER_FIELDS, 'time');
    expect(coerceTrackValue(time, '9pm')).toBe('21:00');
    expect(coerceTrackValue(time, 'midnight')).toBe('00:00');
    expect(coerceTrackValue(time, 'banana')).toBeUndefined();
    expect(formatTrackValue(time, '21:5')).toBe('21:05');
    expect(formatTrackValue(time, 'evening')).toBe('19:00');
    expect(formatTrackValue(time, '')).toBe('—');
  });

  it('upgrades a saved text Time field to the clock kind, keeping a parseable value', () => {
    const oldFields = DEFAULT_TRACKER_FIELDS.map((f) => (f.id === 'time' ? { ...f, kind: 'text' as const, value: 'evening' } : f));
    const merged = mergeStatsConfig(DEFAULT_TRACKER, undefined, { fields: oldFields });
    const time = merged.fields.find((f) => f.id === 'time')!;
    expect(time.kind).toBe('time');
    expect(time.value).toBe('19:00');
    // a custom field with its own id is left alone
    const custom = mergeStatsConfig(DEFAULT_TRACKER, undefined, {
      fields: [{ ...time, id: 'myclock', label: 'My clock', kind: 'text', value: 'whenever' }],
    });
    expect(custom.fields[0].kind).toBe('text');
  });

  it('the default updater prompts ask for both directions', () => {
    expect(DEFAULT_RPG_PROMPT).toMatch(/CAN GO UP and they CAN GO DOWN/);
    expect(DEFAULT_RPG_PROMPT).toMatch(/Lower a meter for rejection, lies, cruelty/);
    expect(DEFAULT_RPG_PROMPT).toMatch(/small talk moves 0–3/);
    expect(DEFAULT_RPG_PROMPT).toContain('ABSOLUTE numbers');
    expect(DEFAULT_TRACKER_PROMPT).toMatch(/money goes DOWN when \{\{user\}\} spends/);
  });
});

describe('RPG stats — real impact on the roleplay', () => {
  it('states what each meter level means and orders the narrator to act on it', () => {
    const block = statsBlock('rpg', { ...DEFAULT_RPG, enabled: true }, { love: 90, trust: 10, mood: 'wary' }, 'Liana', 'Jack');
    expect(block).toContain('CANONICAL, and they MUST drive this reply');
    expect(block).toContain('- Love: 90/100 (very high — overwhelming, drives choices)');
    expect(block).toContain('- Trust: 10/100 (very low — almost gone, and it shows)');
    expect(block).toContain('HOW THEY MUST AFFECT THE ROLEPLAY');
    expect(block).toContain('Low values have consequences');
    expect(block).toMatch(/where a meter is 0–35, Liana holds back/);
    expect(block).toMatch(/High values \(65\+\) make Liana open/);
    expect(block).toContain('Mood and Relationship are the current truth');
    expect(block).toContain('show that shift');
    expect(block).toContain('never mention the numbers');
  });

  it('bands meters by their own range, leaves text/number fields unbanded', () => {
    const cfg = {
      ...DEFAULT_RPG,
      enabled: true,
      fields: [
        ...DEFAULT_RPG.fields,
        { id: 'energy', label: 'Energy', icon: 'flame', color: '#fff', kind: 'meter' as const, value: 5, min: 0, max: 10 },
      ],
    };
    const block = statsBlock('rpg', cfg, { energy: 9, love: 50, mood: 'calm', relationship: 'close' }, 'Liana', 'Jack');
    expect(block).toContain('- Energy: 9/10 (very high — overwhelming, drives choices)'); // its own 0..10 range
    expect(block).toContain('- Love: 50/100 (moderate — mixed, in flux)');
    expect(block).toContain('- Mood: calm');
    expect(block).toContain('- Relationship: close');
    expect(block).not.toContain('- Mood: calm (');
  });
});
