import { describe, expect, it } from 'vitest';
import { blankCharacter } from '../src/lib/card';
import { DEFAULT_SETTINGS, getPreset } from '../src/lib/presets';
import { buildPrompt } from '../src/lib/prompt';
import {
  DEFAULT_POWERS,
  DEFAULT_POWER_EXPAND_PROMPT,
  activePowers,
  buildPowerExpandMessages,
  expandPower,
  newPowerRule,
  parsePowerExpand,
  powersBlock,
  powersForThoughts,
  powersReminder,
} from '../src/lib/powers';
import { mergePersistedSettings } from '../src/store/settings';
import type { PowerRule, PowersConfig } from '../src/types';

const rule = (over: Partial<PowerRule> = {}): PowerRule => ({
  ...newPowerRule(),
  id: 'p1',
  name: 'Irresistible',
  kind: 'passive',
  rule: '{{user}} is irresistible: nobody can lie to {{user}}, everyone is drawn to them.',
  enabled: true,
  ...over,
});

const cfg = (over: Partial<PowersConfig> = {}): PowersConfig => ({
  enabled: true,
  rules: [rule()],
  expandPrompt: DEFAULT_POWER_EXPAND_PROMPT,
  ...over,
});

describe('powers extension — defaults & rules', () => {
  it('is off by default with no rules and the default expand prompt', () => {
    expect(DEFAULT_POWERS.enabled).toBe(false);
    expect(DEFAULT_POWERS.rules).toEqual([]);
    expect(DEFAULT_POWERS.expandPrompt).toBe(DEFAULT_POWER_EXPAND_PROMPT);
    expect(DEFAULT_SETTINGS.extensions.powers.enabled).toBe(false);
    expect(DEFAULT_SETTINGS.taskRoutes.powers).toEqual({ connectionId: null, model: '' });
  });

  it('activePowers returns only enabled rules with text, and nothing while the extension is off', () => {
    const c = cfg({
      rules: [
        rule({ id: 'a' }),
        rule({ id: 'b', enabled: false }),
        rule({ id: 'c', rule: '   ' }),
        rule({ id: 'd', name: 'Charm', kind: 'active', rule: '{{user}} can make anyone obey one command.' }),
      ],
    });
    expect(activePowers(c).map((r) => r.id)).toEqual(['a', 'd']);
    expect(activePowers({ ...c, enabled: false })).toEqual([]);
    expect(activePowers(undefined)).toEqual([]);
  });

  it('builds a high-priority block with every active rule and its kind label', () => {
    const c = cfg({
      rules: [
        rule({ id: 'a' }),
        rule({ id: 'b', name: 'Command', kind: 'action', rule: 'When {{user}} snaps, they must obey.' }),
      ],
    });
    const block = powersBlock(c);
    expect(block).toContain('[Powers — HIGH PRIORITY rules of this story]');
    expect(block).toMatch(/take priority over every other instruction/i);
    expect(block).toContain('- [Passive] Irresistible: {{user}} is irresistible');
    expect(block).toContain('- [Action] Command: When {{user}} snaps');
    expect(block).not.toContain('{{char}}\'s actions, thoughts'); // template text only mentions {{user}}
    // off / empty → nothing injected
    expect(powersBlock({ ...c, enabled: false })).toBe('');
    expect(powersBlock({ ...c, rules: [] })).toBe('');
  });

  it('reminder and thoughts helper carry the same active rules', () => {
    const c = cfg();
    expect(powersReminder(c)).toContain('[Powers check — HIGH PRIORITY, always in effect]');
    expect(powersReminder(c)).toContain('{{user}} is irresistible');
    expect(powersReminder({ ...c, enabled: false })).toBe('');
    expect(powersForThoughts(c)).toContain('[Passive] {{user}} is irresistible');
    expect(powersForThoughts({ ...c, enabled: false })).toBe('');
  });
});

describe('powers extension — prompt injection', () => {
  const char = blankCharacter();
  char.name = 'Mirelle';
  const base = { ...DEFAULT_SETTINGS, userName: 'Hakai', dialogueShare: 0 };

  it('injects the powers block into the system prompt and a reminder at depth 0 when enabled', () => {
    const settings = { ...base, extensions: { ...base.extensions, powers: cfg() } };
    const built = buildPrompt({ char, history: [{ role: 'user', content: 'Hello.' }], settings, preset: getPreset(settings) });
    expect(built.system).toContain('[Powers — HIGH PRIORITY rules of this story]');
    expect(built.system).toContain('Hakai is irresistible'); // macro substituted
    expect(built.system).not.toContain('{{user}}');
    const reminder = built.messages.find((m) => m.content.startsWith('[Powers check'));
    expect(reminder).toBeTruthy();
    expect(reminder!.role).toBe('system');
    expect(reminder!.content).toContain('Hakai is irresistible');
  });

  it('injects nothing while the extension is off or all rules are disabled', () => {
    const off = buildPrompt({ char, history: [{ role: 'user', content: 'Hi.' }], settings: base, preset: getPreset(base) });
    expect(off.system).not.toContain('[Powers');
    expect(off.messages.some((m) => m.content.startsWith('[Powers check'))).toBe(false);
    const settings = { ...base, extensions: { ...base.extensions, powers: cfg({ rules: [rule({ enabled: false })] }) } };
    const offRules = buildPrompt({ char, history: [{ role: 'user', content: 'Hi.' }], settings, preset: getPreset(settings) });
    expect(offRules.system).not.toContain('[Powers');
  });
});

describe('powers extension — AI expand helper', () => {
  it('builds messages with the idea and existing rules, asking for JSON', () => {
    const [sys, user] = buildPowerExpandMessages('user is irresistible', [rule()]);
    expect(sys.content).toContain('{"name": "Short rule name", "kind": "passive|active|action", "rule": "The full rule text."}');
    expect(user.content).toContain('user is irresistible');
    expect(user.content).toContain('- Irresistible: {{user}} is irresistible');
    expect(user.content).not.toContain('No rules exist yet');
    const [, u2] = buildPowerExpandMessages('x', []);
    expect(u2.content).toContain('No rules exist yet');
  });

  it('parses fenced JSON, tolerates prose and a plain-text answer', () => {
    const a = parsePowerExpand('```json\n{"name":"Irresistible","kind":"passive","rule":"Nobody can lie to {{user}}."}\n```');
    expect(a).toEqual({ name: 'Irresistible', kind: 'passive', rule: 'Nobody can lie to {{user}}.' });
    const b = parsePowerExpand('Sure: {"name":"Aura","kind":"active","rule":"Anyone who sees {{user}} freezes."}');
    expect(b).toMatchObject({ name: 'Aura', kind: 'active' });
    const c = parsePowerExpand('"{{user}} commands total attention in any room."', 'My idea');
    expect(c).toEqual({ name: 'My idea', kind: 'passive', rule: '{{user}} commands total attention in any room.' });
  });

  it('falls back to passive for an unknown kind and throws on empty answers', () => {
    expect(parsePowerExpand('{"name":"X","kind":"weird","rule":"A rule long enough."}').kind).toBe('passive');
    expect(() => parsePowerExpand('{"name":"X","rule":"  "}')).toThrow(/empty power rule/i);
    expect(() => parsePowerExpand('short')).toThrow(/usable power rule/i);
  });

  it('runs a small non-streaming helper call on the powers route', async () => {
    let seen: { stream: boolean; model: string } | null = null;
    const orig = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      seen = { stream: body.stream, model: body.model };
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '{"name":"Pull","kind":"passive","rule":"Everyone is drawn to {{user}}."}' }, finish_reason: 'stop' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    try {
      const settings = {
        ...DEFAULT_SETTINGS,
        stream: true,
        connections: [{ ...DEFAULT_SETTINGS.connections[0], apiKey: 'k', model: 'chat-model' }],
        taskRoutes: { ...DEFAULT_SETTINGS.taskRoutes, powers: { connectionId: null, model: 'power-helper' } },
      };
      const out = await expandPower(settings, 'everyone is drawn to user');
      expect(out).toEqual({ name: 'Pull', kind: 'passive', rule: 'Everyone is drawn to {{user}}.' });
      expect(seen).toEqual({ stream: false, model: 'power-helper' });
      await expect(expandPower(settings, '   ')).rejects.toThrow(/idea/i);
    } finally {
      globalThis.fetch = orig;
    }
  });
});

describe('powers extension — settings merge', () => {
  it('keeps valid rules and repairs bad ones when settings are merged', () => {
    const persisted = {
      ...DEFAULT_SETTINGS,
      extensions: {
        ...DEFAULT_SETTINGS.extensions,
        powers: {
          enabled: true,
          expandPrompt: DEFAULT_POWER_EXPAND_PROMPT,
          rules: [
            { id: 'p1', name: 'Irresistible', rule: 'Rule A', kind: 'bogus', enabled: true },
            { name: '', rule: 123 },
            null,
          ],
        } as unknown as PowersConfig,
      },
    };
    const merged = mergePersistedSettings(DEFAULT_SETTINGS, persisted);
    expect(merged.extensions.powers.enabled).toBe(true);
    expect(merged.extensions.powers.rules).toHaveLength(2);
    expect(merged.extensions.powers.rules[0]).toMatchObject({ id: 'p1', name: 'Irresistible', rule: 'Rule A', kind: 'passive', enabled: true });
    expect(merged.extensions.powers.rules[1].rule).toBe('');
  });
});
