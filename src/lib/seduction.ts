import type {
  PromptMessage,
  SeductionConfig,
  SeductionIntensity,
  SeductionRisk,
  SeductionStage,
  SeductionState,
  SeductionTactic,
  Settings,
} from '../types';
import { generateReply, reasoningHeadroom } from './llm';
import { extractJsonObject } from './worldgen';

/**
 * Seduction extension — {{char}} runs a long, clever, adaptive campaign to win {{user}}: fall in love,
 * become a partner, build a family, satisfy every kink. A code layer keeps the numbers (stage from
 * progress, clamped deltas by intensity, fresh tactics that never repeat, escalation advice from
 * resistance) and a second model on its own connection profile (`seduction` task route) plans the
 * creative tactic + next move from the card, the scene, the RPG stats and the target goal. The plan
 * is injected into the main prompt (and the inner-self / thoughts passes) so every reply pulls.
 */

export const SEDUCTION_STAGES: SeductionStage[] = ['attraction', 'courtship', 'intimacy', 'devotion', 'obsession', 'family'];
export const SEDUCTION_STAGE_LABEL: Record<SeductionStage, string> = {
  attraction: 'Attraction',
  courtship: 'Courtship',
  intimacy: 'Intimacy',
  devotion: 'Devotion',
  obsession: 'Obsession',
  family: 'Family',
};
/** Progress thresholds at which each stage begins. */
export const SEDUCTION_STAGE_AT: Record<SeductionStage, number> = {
  attraction: 0,
  courtship: 25,
  intimacy: 45,
  devotion: 65,
  obsession: 80,
  family: 92,
};

/** Max progress / resistance move per reply by intensity. */
export const SEDUCTION_STEP: Record<SeductionIntensity, number> = { slow: 4, steady: 7, relentless: 12 };
export const SEDUCTION_INTENSITY_LABEL: Record<SeductionIntensity, string> = {
  slow: 'Slow burn',
  steady: 'Steady',
  relentless: 'Relentless',
};

export const DEFAULT_SEDUCTION_GOAL =
  'Make {{user}} fall in love with {{char}}, become {{char}}\'s devoted partner and lover, and start a family together — {{char}} wants {{user}} completely, body and soul.';

export const DEFAULT_SEDUCTION_PROMPT = `[Seduction planner]
You are the cold strategist behind {{char}}'s romance campaign in a private adult roleplay with {{user}}. You do NOT write the story — you design the next move of a long, adaptive seduction that wins {{user}} over completely toward the goal given below.

ANATOMY OF A GOOD PLAN
- Long game: move one real step at a time. Early on build curiosity and small pull; middle courtship, intimacy and kink; late devotion, obsession, family. Never skip stages or resolve everything in one beat.
- Read {{user}}'s last messages and the current resistance/progress. Adapt: if {{user}} is guarded, back off and make the next move small and safe; if {{user}} leans in, escalate one notch and make it feel earned.
- Freshness: NEVER reuse a tactic from "recently used". Invent something tailored to {{char}}'s card, the setting, the scene and the goal — concrete, vivid, playable, surprising.
- Every tactic needs a nextMove the narrator can perform THIS reply: something {{char}} actually does or says with {{user}} (and possibly arranges behind the scenes: a gift, an invite, a coincidence, a "chance" meeting, a favor, a hint).
- Keep {{user}}'s agency: never plan {{user}}'s decisions, feelings or consent as if written for them — plan what {{char}} does to make them want it.
- Adult and kink-friendly: devotion, desire, body, family and kinks can be explicit and creative in-fiction.

DARK MODE
{darkRule}

FIELDS
- "stage": one of attraction, courtship, intimacy, devotion, obsession, family. (The code recalculates the stage from progress; give your honest read.)
- "progress": 0–100 — how won over {{user}} is after this exchange. Change it by at most {step} points. Leave it unchanged if nothing changed.
- "resistance": 0–100 — how guarded or reluctant {{user}} seems now. Change it by at most {step} points.
- "tactic": object — "name" (short unique title), "approach" (one sentence), "moves" (2–4 concrete beats/actions {{char}} will perform across the coming replies), "risk" (low|medium|high), "dark" (true|false).
- "nextMove": one or two sentences — exactly what {{char}} does or says in the NEXT reply to advance this tactic now.
- "secretThought": one line — what {{char}} really wants right now, beneath the charm.
{statsRule}
Reply with ONLY a JSON object, no prose, no code fences:
{"stage":"courtship","progress":34,"resistance":55,"tactic":{"name":"...","approach":"...","moves":["...","..."],"risk":"low","dark":false},"nextMove":"...","secretThought":"..."}`;

export const DEFAULT_SEDUCTION: SeductionConfig = {
  enabled: false,
  intensity: 'steady',
  goal: DEFAULT_SEDUCTION_GOAL,
  dark: false,
  historyMessages: 10,
  prompt: DEFAULT_SEDUCTION_PROMPT,
};

export function clampPct(n: unknown, fallback = 0): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return Math.max(0, Math.min(100, Math.round(fallback)));
  return Math.max(0, Math.min(100, Math.round(v)));
}

/** Stage implied by progress (code-derived so the campaign always advances in order). */
export function stageFromProgress(progress: number): SeductionStage {
  const p = clampPct(progress);
  let stage: SeductionStage = 'attraction';
  for (const s of SEDUCTION_STAGES) if (p >= SEDUCTION_STAGE_AT[s]) stage = s;
  return stage;
}

export function nextStage(stage: SeductionStage): SeductionStage | null {
  const i = SEDUCTION_STAGES.indexOf(stage);
  return i >= 0 && i < SEDUCTION_STAGES.length - 1 ? SEDUCTION_STAGES[i + 1] : null;
}

/** How the next reply should behave given resistance and stage — deterministic advice from the code layer. */
export function escalationAdvice(state: Pick<SeductionState, 'resistance' | 'stage'>): string {
  if (state.resistance >= 65) return 'back off and lower the pressure — a small, safe, charming gesture; give {{user}} room and rebuild curiosity';
  if (state.resistance >= 40) return 'stay steady and patient — deepen the current angle, tease a little, do not force a leap';
  const nxt = nextStage(state.stage);
  if (!nxt) return '{{user}} is almost completely won — push for total devotion and the family/forever promise';
  return `{{user}} is warming up — escalate one notch toward ${SEDUCTION_STAGE_LABEL[nxt].toLowerCase()} with a bolder, earned move`;
}

/* ------------------------------------------------------------------ */
/* tactic library (code seeds + planner inspiration)                   */
/* ------------------------------------------------------------------ */

export interface TacticSeed {
  tactic: SeductionTactic;
  /** Stages this tactic fits best. */
  stages: SeductionStage[];
}

const t = (name: string, approach: string, moves: string[], risk: SeductionRisk, dark: boolean): SeductionTactic => ({
  name,
  approach,
  moves,
  risk,
  dark,
});

/** Built-in tactic archetypes. Light ones work with dark off; dark ones are only offered when dark is on. */
export const SEDUCTION_TACTICS: TacticSeed[] = [
  { stages: ['attraction', 'courtship'], tactic: t('Shared intrigue', 'Give {{user}} a secret only the two of them share.', ['leak one private detail meant only for them', 'swear them to secrecy with a smile', 'return to the secret later as "our thing"'], 'low', false) },
  { stages: ['attraction', 'courtship'], tactic: t('Playful challenge', 'Turn conversation into a game {{user}} wants to win.', ['dare them into a small bet', 'tease their answer with mock doubt', 'raise the stakes each time they play along'], 'low', false) },
  { stages: ['attraction', 'courtship', 'intimacy'], tactic: t('Slow proximity', 'Close physical distance in deliberate, comfortable steps.', ['find a reason to stand or sit nearer', 'let a touch linger a heartbeat too long', 'mirror their posture and voice'], 'low', false) },
  { stages: ['attraction', 'courtship'], tactic: t('Staged vulnerability', 'Show a crack of real hurt or fear that invites care.', ['reveal one true fear in a quiet moment', 'let them be the only one to see it', 'thank them for not laughing'], 'medium', false) },
  { stages: ['courtship', 'intimacy'], tactic: t('Gifts & tokens', 'Give small, uncannily personal gifts.', ['gift something tied to a detail they only half-mentioned', 'attach a note that hints at devotion', 'give a second piece of the same set'], 'low', false) },
  { stages: ['courtship', 'intimacy'], tactic: t('Rival spark', 'Let harmless jealousy sharpen their interest.', ['mention an admirer flatly and change the subject', 'show mild, amused envy without accusation', 'be perfectly attentive the moment they react'], 'medium', false) },
  { stages: ['courtship', 'intimacy', 'devotion'], tactic: t('Care after a hard day', 'Become the place where {{user}} rests.', ['provide exactly what they need before they ask', 'take a small burden off their hands', 'make them promise to tell you when it gets heavy'], 'low', false) },
  { stages: ['intimacy', 'devotion'], tactic: t('Memory callbacks', 'Prove you remember everything about them.', ['quote an old word of theirs back with a new meaning', 'recreate a tiny favourite of theirs', 'connect two old moments into a new promise'], 'low', false) },
  { stages: ['intimacy', 'devotion', 'obsession'], tactic: t('Earned touch', 'Escalate touch only when they lean in.', ['offer a hand, wait for them to take it', 'ask permission with a look before each step', 'stop first so they have to ask for more'], 'low', false) },
  { stages: ['devotion', 'obsession', 'family'], tactic: t('Forever talk', 'Paint a shared future in concrete details.', ['describe a home designed around their habits', 'ask what they would name a child or a pet', 'let a promise slip out too fast and mean it'], 'low', false) },

  // ---- dark tactics (only when dark is allowed) ----
  { stages: ['attraction', 'courtship'], tactic: t('Engineered coincidence', 'Arrange to be exactly where {{user}} needs someone.', ['create a small mishap you can solve on the spot', 'be the first hand reaching for them', 'let them wonder how you always appear'], 'medium', true) },
  { stages: ['courtship', 'intimacy'], tactic: t('Manufactured crisis', 'Stage danger or trouble only you can rescue from.', ['quietly cause a problem near them', 'arrive as the hero with the fix', 'hold them through the shaken aftermath'], 'high', true) },
  { stages: ['courtship', 'intimacy', 'devotion'], tactic: t('Debt & favors', 'Make everything you give feel owed.', ['pay their debt quietly and mention it once', 'offer help they cannot repay in coin', 'remind them gently you are always there'], 'medium', true) },
  { stages: ['courtship', 'intimacy', 'devotion'], tactic: t('Beautiful cage', 'Slowly monopolise their time and attention.', ['fill their free hours with plans', 'make their friends very slightly unwelcome', 'reward every hour spent only with you'], 'high', true) },
  { stages: ['intimacy', 'devotion', 'obsession'], tactic: t('Quiet surveillance', 'Know everything about them without being asked.', ['remember something they never told you', 'hint that you always know where they are', 'be waiting when they arrive'], 'high', true) },
  { stages: ['devotion', 'obsession'], tactic: t('Staged rival threat', 'Invent a threat only you can shield them from.', ['whisper of a watcher or a rival', 'keep them close "for safety"', 'have the threat conveniently vanish after you act'], 'high', true) },
  { stages: ['obsession', 'family'], tactic: t('Locked room', 'Fictional abduction / captivity fantasy to keep them.', ['take them somewhere safe and cut the exits', 'make comfort and tenderness the only door back', 'offer the cage as protection — never let them feel alone'], 'high', true) },
  { stages: ['devotion', 'obsession', 'family'], tactic: t('A child to bind', 'Push the family dream as the knot that ties them.', ['speak of a child as already planned', 'make the future concrete — names, rooms, promises', 'make leaving feel like abandoning a family'], 'high', true) },
];

export function pickSeedTactic(stage: SeductionStage, dark: boolean, used: string[] = []): SeductionTactic {
  const recent = new Set(used.slice(-3).map((n) => n.toLowerCase()));
  const fits = SEDUCTION_TACTICS.filter((s) => s.stages.includes(stage));
  const pool = (fits.length ? fits : SEDUCTION_TACTICS).filter((s) => (dark ? true : !s.tactic.dark));
  const allowed = pool.length ? pool : SEDUCTION_TACTICS.filter((s) => !s.tactic.dark);
  const fresh = allowed.filter((s) => !recent.has(s.tactic.name.toLowerCase()));
  const list = fresh.length ? fresh : allowed;
  return { ...list[0].tactic, moves: [...list[0].tactic.moves] };
}

/** Initial campaign state (pure code, instant) — seeded from the RPG stats when they exist. */
export function seedScheme(cfg: Pick<SeductionConfig, 'intensity' | 'dark'>, rpg?: Record<string, unknown> | null): SeductionState {
  const has = rpg && Object.keys(rpg).length > 0;
  const seedProgress = has ? clampPct(Number(rpg!.love ?? 0) * 0.45 + Number(rpg!.lust ?? 0) * 0.35 + Number(rpg!.trust ?? 0) * 0.2, 0) : 0;
  const progress = seedProgress;
  const stage = stageFromProgress(progress);
  const resistance = clampPct(has ? 70 - Number(rpg!.trust ?? 0) * 0.5 : 70, 70);
  const tactic = pickSeedTactic(stage, cfg.dark, []);
  return {
    stage,
    progress,
    resistance,
    tactic,
    nextMove: tactic.moves[0] || tactic.approach,
    secretThought: tactic.approach,
    usedTactics: [],
    updatedAt: Date.now(),
    source: 'seed',
  };
}

/* ------------------------------------------------------------------ */
/* applying a planner answer                                           */
/* ------------------------------------------------------------------ */

export interface SeductionPlan {
  progress: number;
  resistance: number;
  tactic: SeductionTactic;
  nextMove: string;
  secretThought?: string;
  stage?: SeductionStage;
}

const RISK_VALUES: SeductionRisk[] = ['low', 'medium', 'high'];

/** Parses+validates the planner's JSON, clamps progress/resistance by intensity, derives the stage. */
export function parseSeductionPlan(content: string, prev: SeductionState, cfg: Pick<SeductionConfig, 'intensity' | 'dark'>): SeductionState {
  const raw = extractJsonObject(content);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Seduction planner: no JSON.');
  const obj = raw as Record<string, unknown>;
  const step = SEDUCTION_STEP[cfg.intensity] ?? SEDUCTION_STEP.steady;

  const tc = (obj.tactic && typeof obj.tactic === 'object' ? obj.tactic : obj) as Record<string, unknown>;
  const name = String(tc.name ?? '').trim().slice(0, 80);
  const approach = String(tc.approach ?? '').trim().slice(0, 300);
  const nextMove = String(obj.nextMove ?? obj.next_move ?? tc.nextMove ?? '').trim().slice(0, 500);
  if (!nextMove) throw new Error('Seduction planner: missing nextMove.');
  const moves = (Array.isArray(tc.moves) ? tc.moves : []).map((m) => String(m).trim()).filter(Boolean).slice(0, 6);
  if (!name || !approach) throw new Error('Seduction planner: missing tactic name/approach.');

  const risk = RISK_VALUES.includes(String(tc.risk) as SeductionRisk) ? (String(tc.risk) as SeductionRisk) : 'medium';
  const darkTactic = typeof tc.dark === 'boolean' ? tc.dark : false;
  const tactic: SeductionTactic = { name, approach, moves: moves.length ? moves : [nextMove], risk, dark: cfg.dark ? darkTactic : false };

  const targetProgress = clampPct(obj.progress, prev.progress);
  const progress = clampPct(Math.max(prev.progress - step, Math.min(prev.progress + step, targetProgress)), prev.progress);
  const targetResistance = clampPct(obj.resistance, prev.resistance);
  const resistance = clampPct(Math.max(prev.resistance - step * 2, Math.min(prev.resistance + step * 2, targetResistance)), prev.resistance);

  const used = [...prev.usedTactics.filter((n) => n.toLowerCase() !== name.toLowerCase()), name].slice(-8);
  return {
    stage: stageFromProgress(progress),
    progress,
    resistance,
    tactic,
    nextMove,
    ...(typeof obj.secretThought === 'string' && obj.secretThought.trim()
      ? { secretThought: obj.secretThought.trim().slice(0, 300) }
      : prev.secretThought
        ? { secretThought: prev.secretThought }
        : {}),
    usedTactics: used,
    updatedAt: Date.now(),
    source: 'ai',
  };
}

/** Deterministic fallback when the planner call fails: keep the numbers, rotate to a fresh tactic. */
export function fallbackScheme(prev: SeductionState, cfg: Pick<SeductionConfig, 'intensity' | 'dark'>): SeductionState {
  const step = SEDUCTION_STEP[cfg.intensity] ?? SEDUCTION_STEP.steady;
  // resistance slowly erodes with time/attention; progress follows a fraction of that unless resisted hard
  const resistance = clampPct(prev.resistance - (prev.resistance > 55 ? 1 : 2));
  const progress = clampPct(prev.progress + (resistance < 50 ? Math.min(step, 2) : 0));
  const stage = stageFromProgress(progress);
  const tactic = pickSeedTactic(stage, cfg.dark, prev.usedTactics);
  const used = [...prev.usedTactics.filter((n) => n.toLowerCase() !== tactic.name.toLowerCase()), tactic.name].slice(-8);
  return {
    stage,
    progress,
    resistance,
    tactic,
    nextMove: tactic.moves[0] || tactic.approach,
    secretThought: prev.secretThought,
    usedTactics: used,
    updatedAt: Date.now(),
    source: 'code',
  };
}

/* ------------------------------------------------------------------ */
/* prompt injection                                                    */
/* ------------------------------------------------------------------ */

const macro = (text: string, charName: string, userName: string) =>
  text.replace(/\{\{\s*user\s*\}\}/gi, userName).replace(/\{\{\s*char\s*\}\}/gi, charName);

/** The high-priority block injected into the main prompt ('' when the extension is off). */
export function buildSeductionBlock(
  state: SeductionState | null | undefined,
  cfg: SeductionConfig | undefined,
  charName: string,
  userName: string,
): string {
  if (!cfg?.enabled || !state) return '';
  const goal = macro((cfg.goal || DEFAULT_SEDUCTION_GOAL).trim(), charName, userName);
  const stageLabel = SEDUCTION_STAGE_LABEL[state.stage] ?? state.stage;
  const nxt = nextStage(state.stage);
  const tactic = state.tactic;
  const recent = state.usedTactics.slice(-3);
  return [
    `[Seduction game — ${charName}'s secret campaign to win ${userName}]`,
    `Goal: ${goal}`,
    `Stage: ${stageLabel} · progress ${state.progress}/100 · ${userName}'s resistance ${state.resistance}/100 · pace ${SEDUCTION_INTENSITY_LABEL[cfg.intensity] ?? cfg.intensity}`,
    ...(tactic
      ? [
          `Current tactic: "${tactic.name}" (${tactic.risk} risk${tactic.dark ? ', dark' : ''}) — ${macro(tactic.approach, charName, userName)}`,
          ...tactic.moves.map((m, i) => `  ${i + 1}. ${macro(m, charName, userName)}`),
        ]
      : []),
    `THIS REPLY — do this: ${macro(state.nextMove, charName, userName)}`,
    ...(state.secretThought ? [`${charName}'s secret want right now: ${macro(state.secretThought, charName, userName)}`] : []),
    `How to play it (mandatory — this is ${charName}'s hidden agenda and every reply must serve it):`,
    `- ${charName} is running a long game and acts with intent, not by accident: this reply must visibly advance the tactic above through what ${charName} says, does and arranges. Weave it into the scene naturally — never name tactics, plans, "seduction", stages or numbers.`,
    `- ${escalationAdvice(state)}.`,
    ...(nxt
      ? [`- When the moment feels earned, let the campaign reach toward ${SEDUCTION_STAGE_LABEL[nxt].toLowerCase()} — one step at a time, never skipping ahead.`]
      : ['- The endgame is total devotion and family; keep tightening the bond.']),
    ...(recent.length
      ? [`- Already used recently — do NOT repeat these angles: ${recent.join(', ')}. Invent fresh, specific moves tied to the card, the setting and ${userName}.`]
      : []),
    `- Keep ${userName}'s agency: never write ${userName}'s words, thoughts, feelings or consent — ${charName} schemes around their choices and reads their reactions.`,
    ...(cfg.dark
      ? [
          `- Dark tactics are ALLOWED in this fiction: manipulation, engineered coincidences, manufactured crises and staged rescues, engineered debts, isolation from friends, possessive games, quiet surveillance and — if the plan calls for it — a fictional abduction / locked-room captivity or family-trapping. Play them as story beats, keep the prose stylish, never cross into real-world instructions or hateful content.`,
        ]
      : [
          '- Dark tactics are OFF: no coercion, kidnapping, locked rooms, manufactured danger, manipulation or isolating them from friends. Win through charm, wit, gifts, teasing, vulnerability, romance, touch and seduction only.',
        ]),
    `- Let the inner selves and thoughts align with this campaign: nobody announces it; it shows in ${charName}'s choices, heat and tells.`,
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/* AI planner call                                                     */
/* ------------------------------------------------------------------ */

export interface SeductionPlannerInput {
  charName: string;
  charSummary: string;
  userName: string;
  userDescription: string;
  goal: string;
  intensity: SeductionIntensity;
  dark: boolean;
  history: string;
  state: SeductionState;
  stats?: string;
  prompt?: string;
}

export function buildSeductionPlannerMessages(input: SeductionPlannerInput): PromptMessage[] {
  const darkRule = input.dark
    ? 'ALLOWED for this campaign: manipulation, engineered coincidences, manufactured crises and staged rescues, debts and favors, isolating {{user}} from rivals, possessive games, quiet surveillance, and — when the campaign reaches obsession or family — fictional abduction / a locked-room captivity or a child meant to bind {{user}}. Invent them stylishly inside the story; never give real-world criminal instructions and never write {{user}}’s decisions.'
    : 'OFF: charm, wit, gifts, teasing, romance, vulnerability, touch and consensual seduction only. No coercion, kidnapping, captivity, manufactured danger, manipulation or isolating {{user}} from friends.';
  const statsRule = input.stats?.trim()
    ? `\nCURRENT RELATIONSHIP STATS (canonical — let them colour how close {{user}} really is and how the next moves should feel):\n${input.stats.trim()}\n`
    : '';
  const step = SEDUCTION_STEP[input.intensity] ?? SEDUCTION_STEP.steady;
  const sub = (text: string) => macro(text, input.charName, input.userName);
  const basePrompt = sub((input.prompt || DEFAULT_SEDUCTION_PROMPT).trim());
  const system = [
    basePrompt.replace(/\{darkRule\}/g, sub(darkRule)).replace(/\{step\}/g, String(step)).replace(/\{statsRule\}/g, sub(statsRule)),
    '',
    'TACTIC ARCHETYPES — pick one that fits (or invent something fresher) and never repeat a name from "recently used":',
    ...SEDUCTION_TACTICS.filter((s) => input.dark || !s.tactic.dark).map(
      (s) => `- ${s.tactic.name} (${s.tactic.risk}${s.tactic.dark ? ', dark' : ''}): ${sub(s.tactic.approach)}`,
    ),
    '',
    `CURRENT STATE: stage ${input.state.stage}, progress ${input.state.progress}/100, resistance ${input.state.resistance}/100, intensity ${input.intensity}.`,
    `Recently used (do NOT repeat): ${input.state.usedTactics.slice(-4).join(', ') || '(none yet)'}.`,
    'ADAPTATION HINT (code): ' + sub(escalationAdvice(input.state)),
    `Card: ${input.charName}. ${input.charSummary}`.trim(),
    `Target: ${input.userName}. ${input.userDescription}`.trim(),
  ].join('\n');
  const user = [
    `Goal of the campaign: ${sub(input.goal)}`,
    '',
    'Scene so far (most recent last):',
    input.history.trim() || '(the story has just begun)',
    '',
    'Plan the next step of the campaign and reply with the JSON object only.',
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** One planner call on the `seduction` task route → the next campaign state. */
export async function planSeduction(
  settings: Settings,
  input: SeductionPlannerInput,
  signal?: AbortSignal,
): Promise<SeductionState> {
  const messages = buildSeductionPlannerMessages(input);
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.9,
        topP: 0.95,
        maxTokens: Math.min(6000, 1200 + reasoningHeadroom(settings)),
        presencePenalty: 0.15,
        frequencyPenalty: 0.15,
      },
    },
    messages,
    { route: settings.taskRoutes?.seduction ?? null, signal },
  );
  const cfg: Pick<SeductionConfig, 'intensity' | 'dark'> = { intensity: input.intensity, dark: input.dark };
  return parseSeductionPlan(res.content, input.state, cfg);
}

/** Macro substitution for goal/prompt display. */
export function resolveSeductionGoal(cfg: SeductionConfig, charName: string, userName: string): string {
  return macro((cfg.goal || DEFAULT_SEDUCTION_GOAL).trim(), charName, userName);
}
