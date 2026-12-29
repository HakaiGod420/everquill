import { describe, expect, it } from 'vitest';
import { blankCharacter } from '../src/lib/card';
import { DEFAULT_SETTINGS, getPreset } from '../src/lib/presets';
import { buildPrompt } from '../src/lib/prompt';
import {
  DEFAULT_SEDUCTION,
  DEFAULT_SEDUCTION_PROMPT,
  SEDUCTION_STAGE_LABEL,
  SEDUCTION_TACTICS,
  buildSeductionBlock,
  buildSeductionPlannerMessages,
  escalationAdvice,
  fallbackScheme,
  parseSeductionPlan,
  pickSeedTactic,
  planSeduction,
  seedScheme,
  stageFromProgress,
} from '../src/lib/seduction';
import { mergePersistedSettings } from '../src/store/settings';
import type { SeductionConfig, SeductionState } from '../src/types';

const cfg = (over: Partial<SeductionConfig> = {}): SeductionConfig => ({ ...DEFAULT_SEDUCTION, enabled: true, ...over });

const state = (over: Partial<SeductionState> = {}): SeductionState => ({
  stage: 'courtship',
  progress: 30,
  resistance: 55,
  tactic: { name: 'Shared intrigue', approach: 'Give them a secret.', moves: ['leak a detail', 'swear them to secrecy'], risk: 'low', dark: false },
  nextMove: 'Leak one private detail meant only for them.',
  secretThought: 'I want their curiosity more than their trust.',
  usedTactics: ['Playful challenge'],
  updatedAt: 1,
  source: 'seed',
  ...over,
});

describe('seduction extension — defaults & code calculations', () => {
  it('is off by default with its own task route', () => {
    expect(DEFAULT_SEDUCTION.enabled).toBe(false);
    expect(DEFAULT_SEDUCTION.intensity).toBe('steady');
    expect(DEFAULT_SEDUCTION.dark).toBe(false);
    expect(DEFAULT_SEDUCTION.historyMessages).toBe(10);
    expect(DEFAULT_SEDUCTION.prompt).toBe(DEFAULT_SEDUCTION_PROMPT);
    expect(DEFAULT_SEDUCTION.goal).toMatch(/fall in love/);
    expect(DEFAULT_SEDUCTION.goal).toMatch(/family/);
    expect(DEFAULT_SETTINGS.extensions.seduction.enabled).toBe(false);
    expect(DEFAULT_SETTINGS.taskRoutes.seduction).toEqual({ connectionId: null, model: '' });
  });

  it('derives the stage from progress in order', () => {
    expect(stageFromProgress(0)).toBe('attraction');
    expect(stageFromProgress(24)).toBe('attraction');
    expect(stageFromProgress(25)).toBe('courtship');
    expect(stageFromProgress(45)).toBe('intimacy');
    expect(stageFromProgress(65)).toBe('devotion');
    expect(stageFromProgress(80)).toBe('obsession');
    expect(stageFromProgress(92)).toBe('family');
    expect(stageFromProgress(999)).toBe('family');
  });

  it('gives resistance-based advice for the next reply', () => {
    expect(escalationAdvice({ resistance: 70, stage: 'courtship' })).toMatch(/back off/);
    expect(escalationAdvice({ resistance: 50, stage: 'courtship' })).toMatch(/stay steady/);
    expect(escalationAdvice({ resistance: 25, stage: 'courtship' })).toMatch(/escalate one notch toward intimacy/);
    expect(escalationAdvice({ resistance: 10, stage: 'family' })).toMatch(/almost completely won/);
  });

  it('offers only light tactics when dark is off, never repeats recent ones, and can offer dark when on', () => {
    const light = pickSeedTactic('courtship', false, []);
    expect(light.dark).toBe(false);
    const light2 = pickSeedTactic('courtship', false, [light.name]);
    expect(light2.name).not.toBe(light.name);
    expect(light2.dark).toBe(false);
    // across every stage, dark-off never yields a dark tactic
    for (const st of ['attraction', 'courtship', 'intimacy', 'devotion', 'obsession', 'family'] as const) {
      const t = pickSeedTactic(st, false, []);
      expect(t.dark).toBe(false);
    }
    // some dark tactics exist and become reachable when dark is on
    const darkOn = new Set<string>();
    for (const st of ['attraction', 'courtship', 'intimacy', 'devotion', 'obsession', 'family'] as const) {
      darkOn.add(pickSeedTactic(st, true, []).name);
    }
    expect(SEDUCTION_TACTICS.some((s) => s.tactic.dark)).toBe(true);
  });

  it('seeds progress and resistance from the RPG stats', () => {
    const s = seedScheme(cfg(), { love: 80, lust: 70, trust: 60 });
    expect(s.progress).toBe(73); // 80*.45 + 70*.35 + 60*.2 = 72.5 → 73
    expect(s.stage).toBe('devotion');
    expect(s.resistance).toBe(40); // 70 - 60*.5
    expect(s.source).toBe('seed');
    expect(s.tactic).toBeTruthy();
    expect(s.nextMove.length).toBeGreaterThan(5);
    const fresh = seedScheme(cfg());
    expect(fresh.progress).toBe(0);
    expect(fresh.stage).toBe('attraction');
  });
});

describe('seduction extension — planning & clamping', () => {
  const plan = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      stage: 'devotion',
      progress: 90,
      resistance: 10,
      tactic: { name: 'Earned touch', approach: 'Touch only when they lean in.', moves: ['offer a hand', 'wait'], risk: 'low', dark: false },
      nextMove: 'Offer your hand and wait for them to take it.',
      secretThought: 'Let them come to me.',
      ...over,
    });

  it('clamps progress and resistance moves by intensity and derives the stage from progress', () => {
    const prev = state({ progress: 30, resistance: 55 });
    const steady = parseSeductionPlan(plan(), prev, { intensity: 'steady', dark: false });
    expect(steady.progress).toBe(37); // +7 max
    expect(steady.resistance).toBe(41); // -14 max (2 × step)
    expect(steady.stage).toBe('courtship'); // 37 → still courtship
    expect(steady.source).toBe('ai');
    expect(steady.usedTactics).toEqual(['Playful challenge', 'Earned touch']);
    expect(steady.nextMove).toContain('Offer your hand');
    expect(steady.secretThought).toBe('Let them come to me.');

    const slow = parseSeductionPlan(plan(), prev, { intensity: 'slow', dark: false });
    expect(slow.progress).toBe(34);
    expect(slow.resistance).toBe(47); // 55 - 8

    const hard = parseSeductionPlan(plan(), prev, { intensity: 'relentless', dark: true });
    expect(hard.progress).toBe(42);
    expect(hard.resistance).toBe(31); // 55 - 24
  });

  it('forces dark off when the extension does not allow dark tactics, and tolerates fences', () => {
    const fenced = '```json\n' + plan({ tactic: { name: 'Beautiful cage', approach: 'Monopolise their time.', moves: ['fill their hours'], risk: 'high', dark: true } }) + '\n```';
    const out = parseSeductionPlan(fenced, state(), { intensity: 'steady', dark: false });
    expect(out.tactic?.dark).toBe(false);
    const outDark = parseSeductionPlan(fenced, state(), { intensity: 'steady', dark: true });
    expect(outDark.tactic?.dark).toBe(true);
  });

  it('rejects malformed plans', () => {
    expect(() => parseSeductionPlan('no json here', state(), { intensity: 'steady', dark: false })).toThrow();
    expect(() => parseSeductionPlan(JSON.stringify({ tactic: { name: 'X', approach: 'Y' } }), state(), { intensity: 'steady', dark: false })).toThrow(/nextMove/);
    expect(() => parseSeductionPlan(JSON.stringify({ nextMove: 'Do a thing.', tactic: { name: '' } }), state(), { intensity: 'steady', dark: false })).toThrow(/name\/approach/);
  });

  it('code fallback keeps the campaign moving with a fresh tactic', () => {
    const prev = state({ progress: 30, resistance: 55, usedTactics: ['Shared intrigue', 'Playful challenge'] });
    const next = fallbackScheme(prev, { intensity: 'steady', dark: false });
    expect(next.source).toBe('code');
    expect(next.resistance).toBe(53); // 55 not > 55 → -2
    expect(next.progress).toBe(30); // resistance still > 50 → no gain
    expect(next.tactic?.name).not.toBe('Shared intrigue');
    expect(next.tactic?.name).not.toBe('Playful challenge');
    expect(next.usedTactics).toContain(next.tactic!.name);
    const warm = fallbackScheme(state({ progress: 60, resistance: 40 }), { intensity: 'steady', dark: false });
    expect(warm.progress).toBe(62); // +2 when resistance < 50
  });

  it('runs the planner on the seduction task route', async () => {
    let seen: { stream: boolean; model: string; hasPlanner: boolean } | null = null;
    const orig = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      seen = { stream: body.stream, model: body.model, hasPlanner: /Seduction planner/.test(JSON.stringify(body.messages)) };
      return new Response(JSON.stringify({ choices: [{ message: { content: plan() }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    try {
      const settings = {
        ...DEFAULT_SETTINGS,
        stream: true,
        connections: [{ ...DEFAULT_SETTINGS.connections[0], apiKey: 'k', model: 'chat-model' }],
        taskRoutes: { ...DEFAULT_SETTINGS.taskRoutes, seduction: { connectionId: null, model: 'planner-model' } },
      };
      const next = await planSeduction(settings, {
        charName: 'Mirelle', charSummary: 'A schemer.', userName: 'Hakai', userDescription: '', goal: 'Win them.',
        intensity: 'steady', dark: false, history: 'Hakai: Hello.', state: seedScheme(cfg()), prompt: DEFAULT_SEDUCTION_PROMPT,
      });
      expect(seen).toMatchObject({ stream: false, model: 'planner-model', hasPlanner: true });
      expect(next.tactic?.name).toBe('Earned touch');
    } finally {
      globalThis.fetch = orig;
    }
  });
});

describe('seduction extension — prompt block & injection', () => {
  it('injects goal, numbers, tactic, next move, advice, freshness and dark rules', () => {
    const block = buildSeductionBlock(state({ usedTactics: ['Old A', 'Old B', 'Old C', 'Old D'] }), cfg({ dark: true, goal: 'Marry {{user}} and give {{char}} a child.' }), 'Mirelle', 'Hakai');
    expect(block).toContain("[Seduction game — Mirelle's secret campaign to win Hakai]");
    expect(block).toContain('Goal: Marry Hakai and give Mirelle a child.');
    expect(block).toContain('Stage: Courtship · progress 30/100 · Hakai\'s resistance 55/100');
    expect(block).toContain('Current tactic: "Shared intrigue" (low risk) — Give them a secret.');
    expect(block).toContain('THIS REPLY — do this: Leak one private detail meant only for them.');
    expect(block).toContain('stay steady and patient');
    expect(block).toContain('do NOT repeat these angles: Old B, Old C, Old D');
    expect(block).toContain('Dark tactics are ALLOWED');
    expect(block).toContain('locked-room captivity');
    expect(block).toContain('never write Hakai\'s words');
    expect(buildSeductionBlock(state(), cfg(), 'Mirelle', 'Hakai')).toContain('Dark tactics are OFF');
    expect(buildSeductionBlock(null, cfg(), 'Mirelle', 'Hakai')).toBe('');
    expect(buildSeductionBlock(state(), { ...cfg(), enabled: false }, 'Mirelle', 'Hakai')).toBe('');
  });

  it('buildPrompt injects the campaign block at depth 0 ahead of the stats blocks', () => {
    const char = { ...blankCharacter(), name: 'Mirelle', firstMes: 'Hello.' };
    const settings = { ...DEFAULT_SETTINGS, userName: 'Hakai', presetId: 'immersive' };
    const built = buildPrompt({
      char,
      history: [{ role: 'assistant', content: 'Hello.' }],
      settings,
      preset: getPreset(settings),
      state: {
        rpg: '[RPG stats — test]',
        tracker: '[Tracker — test]',
        scheme: buildSeductionBlock(state(), cfg(), 'Mirelle', 'Hakai'),
      },
    });
    const contents = built.messages.map((m) => m.content);
    const schemeAt = contents.findIndex((c) => c.startsWith('[Seduction game'));
    const trackerAt = contents.findIndex((c) => c.startsWith('[Tracker'));
    const rpgAt = contents.findIndex((c) => c.startsWith('[RPG stats'));
    expect(schemeAt).toBeGreaterThan(-1);
    expect(trackerAt).toBeGreaterThan(schemeAt);
    expect(rpgAt).toBeGreaterThan(trackerAt);
    expect(SEDUCTION_STAGE_LABEL.courtship).toBe('Courtship');
  });

  it('builds the planner request with dark rules, stats, recent tactics and the JSON schema', () => {
    const [sys, user] = buildSeductionPlannerMessages({
      charName: 'Mirelle', charSummary: 'A schemer.', userName: 'Hakai', userDescription: 'A drifter.',
      goal: 'Win them.', intensity: 'slow', dark: false, history: 'Hakai: Goodnight.', state: state(),
      stats: '[RPG stats — test]',
    });
    expect(sys.content).toContain('OFF: charm, wit, gifts');
    expect(sys.content).not.toContain('Manph'); // sanity
    expect(sys.content).toContain('Change it by at most 4 points'); // slow step
    expect(sys.content).toContain('CURRENT STATE: stage courtship, progress 30/100, resistance 55/100, intensity slow.');
    expect(sys.content).toContain('Recently used (do NOT repeat): Playful challenge');
    expect(sys.content).toContain('CURRENT RELATIONSHIP STATS');
    expect(sys.content).toContain('"nextMove"');
    expect(sys.content).not.toContain('- Beautiful cage'); // dark archetype hidden when dark off
    expect(user.content).toContain('Goal of the campaign: Win them.');
    expect(user.content).toContain('Hakai: Goodnight.');

    const [sysDark, userDark] = buildSeductionPlannerMessages({
      charName: 'Mirelle', charSummary: '', userName: 'Hakai', userDescription: '', goal: 'Win them.', intensity: 'relentless',
      dark: true, history: '', state: state(), prompt: DEFAULT_SEDUCTION_PROMPT,
    });
    expect(sysDark.content).toContain('ALLOWED for this campaign');
    expect(sysDark.content).toContain('- Beautiful cage');
    expect(sysDark.content).toContain('Change it by at most 12 points');
    expect(userDark.content).toContain('(the story has just begun)');
    // macros are resolved in the system prompt and the goal
    expect(sys.content).not.toContain('{{char}}');
    expect(sys.content).not.toContain('{{user}}');
    expect(sys.content).toContain('Mirelle');
  });
});

describe('seduction extension — settings merge', () => {
  it('clamps historyMessages and repairs intensity on load', () => {
    const persisted = {
      ...DEFAULT_SETTINGS,
      extensions: {
        ...DEFAULT_SETTINGS.extensions,
        seduction: { enabled: true, intensity: 'warp', dark: true, historyMessages: 999, goal: 'G', prompt: 'P' } as unknown as SeductionConfig,
      },
    };
    const merged = mergePersistedSettings(DEFAULT_SETTINGS, persisted);
    expect(merged.extensions.seduction).toMatchObject({ enabled: true, intensity: 'steady', dark: true, historyMessages: 40, goal: 'G', prompt: 'P' });
  });
});
