import { describe, expect, it } from 'vitest';
import { blankCharacter } from '../src/lib/card';
import { DEFAULT_SETTINGS, getPreset } from '../src/lib/presets';
import { buildPrompt } from '../src/lib/prompt';
import {
  WORLD_GEN_SYSTEM,
  buildWorldGenMessages,
  extractJsonObject,
  parseWorldGen,
  worldFromDraft,
} from '../src/lib/worldgen';
import type { Character, LoreEntry, Settings, World } from '../src/types';

const entry = (over: Partial<LoreEntry> = {}): LoreEntry => ({
  id: `e-${Math.random().toString(36).slice(2, 7)}`,
  name: 'Entry',
  keys: [],
  secondaryKeys: [],
  content: '',
  enabled: true,
  constant: false,
  selective: false,
  caseSensitive: false,
  insertionOrder: 100,
  position: 'before',
  depth: 4,
  role: 'system',
  ...over,
});

const world = (over: Partial<World> = {}): World => ({
  id: 'w1',
  name: 'Test World',
  description: '',
  entries: [],
  scanDepth: 4,
  tokenBudget: 1500,
  recursive: false,
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

const char = (): Character => ({
  ...blankCharacter(),
  name: 'Mirelle',
  description: 'Keeper of a drowned library.',
});

const settingsWith = (over: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  userName: 'Hakai',
  dialogueShare: 0,
  ...over,
});

describe('world generator — prompt + parsing', () => {
  it('the system prompt asks for entries, constant flags and keywords', () => {
    expect(WORLD_GEN_SYSTEM).toMatch(/constant/i);
    expect(WORLD_GEN_SYSTEM).toMatch(/keywords/i);
    expect(WORLD_GEN_SYSTEM).toMatch(/JSON/);
  });

  it('builds a user message with optional existing world name', () => {
    const [, user] = buildWorldGenMessages('rainy harbor city', 'Old Harbor');
    expect(user.content).toContain('Old Harbor');
    expect(user.content).toContain('rainy harbor city');
  });

  it('extractJsonObject tolerates fences and surrounding prose', () => {
    expect(extractJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJsonObject('Sure! {"a":2} hope that helps')).toEqual({ a: 2 });
    expect(extractJsonObject('nothing here')).toBeNull();
  });

  it('parses a world draft: keyless entries become constant, keys normalised', () => {
    const d = parseWorldGen(
      '{"name":"Drowned City","description":"A flooded harbor.","entries":[{"name":"Setting rule","content":"The sea rose a century ago.","constant":true},{"name":"Silver Keep","keys":["Silver Keep"," the keep "],"content":"The merchant fortress."},{"name":"Black market","content":"Trades in memories.","keys":"black market, under the bridge"}]}',
    );
    expect(d.name).toBe('Drowned City');
    expect(d.entries).toHaveLength(3);
    expect(d.entries[0]).toMatchObject({ name: 'Setting rule', constant: true, keys: [] });
    expect(d.entries[1]).toMatchObject({ keys: ['silver keep', 'the keep'], constant: false });
    expect(d.entries[2].keys).toEqual(['black market', 'under the bridge']);
  });

  it('falls back to constant for an entry without keys and throws when there is nothing usable', () => {
    const d = parseWorldGen('{"entries":[{"name":"No keys","content":"Always true."}]}');
    expect(d.entries[0].constant).toBe(true);
    expect(() => parseWorldGen('sorry, I cannot do that')).toThrow(/did not return a worldbook/i);
    expect(() => parseWorldGen('{"name":"Empty","entries":[]}')).toThrow(/no world entries/i);
  });

  it('worldFromDraft makes valid lore entries with fresh ids and ordered indices', () => {
    const w = worldFromDraft(parseWorldGen('{"name":"W","entries":[{"content":"A","constant":true},{"content":"B","keys":["b"]}]}'));
    expect(w.id).toMatch(/^world_/);
    expect(w.entries).toHaveLength(2);
    expect(w.entries[0]).toMatchObject({ content: 'A', constant: true, enabled: true, position: 'before', role: 'system' });
    expect(w.entries[0].id).not.toBe(w.entries[1].id);
    expect(w.entries[0].insertionOrder).toBeLessThan(w.entries[1].insertionOrder);
    expect(w.entries[1]).toMatchObject({ content: 'B', keys: ['b'], constant: false });
  });
});

describe('worlds in the prompt', () => {
  it('injects always-on entries from active worlds as a World setting block in the system prompt', () => {
    const w = world({ id: 'w1', description: 'A flooded harbor.', entries: [entry({ name: 'Sea rule', content: 'The sea rose a century ago.', constant: true })] });
    const settings = settingsWith({ worlds: [w], activeWorldIds: ['w1'] });
    const built = buildPrompt({ char: char(), history: [{ role: 'user', content: 'Hello.' }], settings, preset: getPreset(settings) });
    expect(built.system).toContain('[World setting — Test World]');
    expect(built.system).toContain('A flooded harbor.');
    expect(built.system).toContain('- Sea rule: The sea rose a century ago.');
    expect(built.system).toContain('always true');
    expect(built.stats.loreMatched).toContain('Sea rule');
  });

  it('world rules stay in the prompt even when the card lorebook is off or its budget is exhausted', () => {
    const w = world({
      id: 'w1',
      tokenBudget: 1,
      entries: [entry({ name: 'Rule', content: 'WORLD-RULE-ALWAYS-THERE', constant: true })],
    });
    const settings = settingsWith({ worlds: [w], activeWorldIds: ['w1'] });
    const preset = { ...getPreset(settings), lorebook: false };
    const built = buildPrompt({ char: char(), history: [{ role: 'user', content: 'Hi.' }], settings, preset });
    expect(built.system).toContain('WORLD-RULE-ALWAYS-THERE');
    expect(built.system).toContain('[World setting — Test World]');
  });

  it('fires keyword entries only when a key appears in recent chat', () => {
    const w = world({
      id: 'w1',
      entries: [entry({ name: 'Silver Keep', keys: ['silver keep'], content: 'The keep is a merchant fortress.' })],
    });
    const settings = settingsWith({ worlds: [w], activeWorldIds: ['w1'] });
    const preset = getPreset(settings);
    const quiet = buildPrompt({ char: char(), history: [{ role: 'user', content: 'Hello.' }], settings, preset });
    expect(quiet.system).not.toContain('merchant fortress');
    const loud = buildPrompt({
      char: char(),
      history: [{ role: 'user', content: 'I walk toward the Silver Keep.' }],
      settings,
      preset,
    });
    expect(loud.system).toContain('The keep is a merchant fortress.');
  });

  it('ignores inactive worlds and disabled entries, and keeps working with no worlds at all', () => {
    const w = world({
      id: 'w1',
      entries: [
        entry({ name: 'Enabled fact', content: 'ENABLED-WORLD-FACT', constant: true }),
        entry({ name: 'Disabled entry', content: 'DISABLED-ENTRY-FACT', constant: true, enabled: false }),
      ],
    });
    const inactive = settingsWith({ worlds: [w], activeWorldIds: [] });
    const a = buildPrompt({ char: char(), history: [{ role: 'user', content: 'Hi.' }], settings: inactive, preset: getPreset(inactive) });
    expect(a.system).not.toContain('ENABLED-WORLD-FACT');
    const active = settingsWith({ worlds: [w], activeWorldIds: ['w1'] });
    const b = buildPrompt({ char: char(), history: [{ role: 'user', content: 'Hi.' }], settings: active, preset: getPreset(active) });
    expect(b.system).toContain('ENABLED-WORLD-FACT');
    expect(b.system).not.toContain('DISABLED-ENTRY-FACT');
    const none = buildPrompt({ char: char(), history: [{ role: 'user', content: 'Hi.' }], settings: settingsWith(), preset: getPreset(settingsWith()) });
    expect(none.system).not.toContain('ENABLED-WORLD-FACT');
  });
});
