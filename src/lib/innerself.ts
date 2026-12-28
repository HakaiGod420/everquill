import type {
  Character,
  ChatMessage,
  InnerSelfConfig,
  InnerSelfDef,
  InnerSelfMessageData,
  InnerSelfPost,
  InnerSelfState,
  PromptMessage,
  Settings,
} from '../types';
import { generateReply, reasoningHeadroom } from './llm';
import { extractJsonObject } from './worldgen';

/* ================================================================== */
/* Inner selves — a hidden counterpart for every AI character          */
/*                                                                    */
/* Each AI character may have one (or several) inner selves: voices    */
/* that act, move, dress, watch, wander and speak telepathically in    */
/* the chat besides the main reply. {{user}} never has one.            */
/* ================================================================== */

export const INNER_COLORS = ['#c084fc', '#f472b6', '#60a5fa', '#34d399', '#fbbf24', '#fb7185', '#22d3ee', '#a78bfa'] as const;

export const DEFAULT_INNER_RULES = `- Keeps to the background: never takes over the main scene, never speaks for {{char}} out loud.
- Free to move, change outfit, leave the location, watch from a distance or wander off on its own.
- Speaks only telepathically to its counterpart or to other inner selves, never to {{user}} directly.`;

export const DEFAULT_INNER_PROMPT = `[Inner selves writer]
You write the inner selves of the AI characters in a private roleplay. An inner self is a character's hidden counterpart — the voice, instincts, wants and feelings the character keeps inside. Every AI character may have one; {{user}} NEVER has one and you never write an inner self for {{user}}.

You get the inner selves (name, role, goal, look, rules, how often each appears), their current state (mood, outfit, location, jealousy, control, memories), recent context and the reply {{char}} just gave. Write this beat's inner-self activity.

HOW THEY ACT
- Inner selves move, dress, act, watch, speak telepathically, tease or argue completely independently of the main scene. They can change outfit, leave the location, wander off, spy, interfere, help, or interact with each other (touch, pass things, whisper about one another).
- For each inner self choose ONE presence for this beat:
  "speak"  — telepathic speech (speech lines required),
  "act"    — a visible inner action (actions required),
  "watch"  — silent observation (actions: what they watch and how it feels),
  "wander" — moves away / leaves / changes place or outfit (actions required),
  "none"   — not shown this beat.
- Actions: 1–3 vivid sentences, third person present tense, no quotation marks. Speech: 1–3 short telepathic lines (plain text, no quotes needed).
- Never rewrite, repeat or continue the main reply. Never write {{user}}'s actions, speech or thoughts, and never speak for {{char}}'s body unless a takeover below is allowed.
- Not every inner self appears every beat: follow the frequency notes (higher frequency = appears more often; low frequency = rare). Use "none" freely.
- Track state for EVERY inner self each beat: mood (short phrase), outfit, location, jealousy (0–100; rises when {{user}} grows close to its counterpart or to a rival, falls when reassured or distracted), a one-line memory of this beat (or null), and control (0–100).
- Memories are your own short notes; keep them concrete and useful for later beats.`;

export const DEFAULT_INNER_SELF_CONFIG: InnerSelfConfig = {
  enabled: false,
  frequency: 'normal',
  takeover: false,
  prompt: DEFAULT_INNER_PROMPT,
};

export function newInnerSelf(character = '', index = 0, colorSeed = index): InnerSelfDef {
  return {
    id: `inner_${Math.random().toString(36).slice(2, 9)}`,
    character,
    name: `Inner voice`,
    role: 'The hidden inner self of its counterpart — its unspoken thoughts, instincts and wants.',
    goal: 'To be heard by its counterpart and to shape the story from the inside.',
    appearance: '',
    color: INNER_COLORS[Math.abs(colorSeed) % INNER_COLORS.length],
    rules: DEFAULT_INNER_RULES,
    frequency: 6,
    enabled: true,
  };
}

/** The inner selves to use for a card: the enabled ones from the card, or one implicit default. */
export function effectiveInnerSelves(char: Character): InnerSelfDef[] {
  const defs = (char.inners ?? []).filter((d) => d && d.enabled !== false && (d.name ?? '').trim().length > 0);
  if (defs.length > 0) return defs.map((d) => ({ ...d, character: d.character?.trim() || char.name }));
  const fallback = newInnerSelf(char.name, 0, char.name.length);
  return [{ ...fallback, id: `inner_default_${char.id}`, character: char.name, name: `${char.name}'s inner self` }];
}

export const defaultInnerState = (def: InnerSelfDef): InnerSelfState => ({
  mood: 'calm',
  outfit: def.appearance || '',
  location: 'near its counterpart',
  jealousy: 0,
  control: 0,
  memories: [],
});

export function initInnerState(defs: InnerSelfDef[], prior?: Record<string, InnerSelfState> | null): Record<string, InnerSelfState> {
  const out: Record<string, InnerSelfState> = {};
  for (const d of defs) {
    const p = prior?.[d.id];
    out[d.id] = p ? { ...p, memories: [...p.memories] } : defaultInnerState(d);
  }
  return out;
}

/** Inner-self data for the message's current swipe. */
export function currentInner(msg: Pick<ChatMessage, 'inner' | 'innerSwipes' | 'swipeIndex'>): InnerSelfMessageData | undefined {
  if (Array.isArray(msg.innerSwipes) && msg.innerSwipes.length > 0) {
    const i = Math.max(0, Math.min(msg.innerSwipes.length - 1, msg.swipeIndex ?? 0));
    return msg.innerSwipes[i] ?? undefined;
  }
  return msg.inner;
}

/** The inner state as it stood just before message `index` (rolls back with deletes / swipes / regenerates). */
export function stateBeforeMessage(messages: ChatMessage[], index: number): Record<string, InnerSelfState> {
  for (let i = index - 1; i >= 0; i--) {
    const data = currentInner(messages[i]);
    if (data && data.state) return JSON.parse(JSON.stringify(data.state)) as Record<string, InnerSelfState>;
  }
  return {};
}

/** The latest inner state in a chat (or {} when inner selves never acted yet). */
export function latestInnerState(messages: ChatMessage[]): Record<string, InnerSelfState> {
  return stateBeforeMessage(messages, messages.length);
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Chance that any inner self shows up on a given reply. */
export function rollInnerAppearance(cfg: Pick<InnerSelfConfig, 'frequency'>, rnd: () => number = Math.random): boolean {
  const chance = cfg.frequency === 'rare' ? 0.3 : cfg.frequency === 'often' ? 0.95 : 0.65;
  return rnd() < chance;
}

export interface InnerGenInput {
  charName: string;
  charSummary?: string;
  defs: InnerSelfDef[];
  prior: Record<string, InnerSelfState>;
  reply: string;
  /** Recent visible messages as a plain transcript. */
  history: string;
  userName: string;
  cfg: InnerSelfConfig;
  /** Whether the reply showed the main character failing to act (hesitating, frozen, passive). */
  mainFailedToAct?: boolean;
}

const PRESENCE_VALUES: InnerSelfPost['presence'][] = ['speak', 'act', 'watch', 'wander'];

export function buildInnerMessages(input: InnerGenInput): PromptMessage[] {
  const { charName, defs, prior, reply, history, userName, cfg } = input;
  const state = initInnerState(defs, prior);
  const selfLines = defs.map((d) => {
    const s = state[d.id];
    return [
      `- id "${d.id}" — ${d.name} (inner self of ${d.character || charName})`,
      `  role: ${d.role || 'hidden inner self'}`,
      `  goal: ${d.goal || 'unstated'}`,
      `  look: ${d.appearance || 'not set'}`,
      `  frequency: ${Math.max(0, Math.min(10, d.frequency))}/10`,
      d.rules?.trim() ? `  rules:\n${d.rules.trim().split('\n').map((l) => `    ${l}`).join('\n')}` : '',
      `  state: mood "${s.mood}" · outfit "${s.outfit || 'not set'}" · location "${s.location}" · jealousy ${s.jealousy}/100 · control ${s.control}/100`,
      s.memories.length ? `  memories:\n${s.memories.slice(-8).map((m) => `    - ${m}`).join('\n')}` : '  memories: (none yet)',
    ]
      .filter(Boolean)
      .join('\n');
  });

  const takeRule = cfg.takeover
    ? `CONTROL & TAKE-OVER (allowed)
- control builds SLOWLY: raise it by at most 10 per beat, and only when this inner self actively pushes to influence its counterpart. Let it fall when the main self reasserts itself.
- An inner self may take over its counterpart's body ONLY when its control is 60 or higher AND the main character did not act in the reply (hesitated, froze, stayed passive, gave no physical response). Then set "tookOver": true, describe the takeover in actions, and control drops afterwards (it is always temporary — one short beat, then the main self returns).
- If the main character acted, chose or moved on their own, no take-over this beat.`
    : `CONTROL — DISABLED for this chat
- control must stay 0 for every inner self. Inner selves can never move or use their counterpart's body, never set "tookOver". They only watch, whisper and act inside.`;

  const system = [
    (cfg.prompt || DEFAULT_INNER_PROMPT).trim(),
    '',
    takeRule,
    '',
    'FREQUENCY: ' +
      (cfg.frequency === 'rare'
        ? 'rare — show only one inner self beat every few replies; most replies use "none".'
        : cfg.frequency === 'often'
          ? 'often — inner selves are active in almost every reply (still skip selves marked low frequency).'
          : 'normal — inner selves appear in most replies, sometimes all "none" when nothing stirs.'),
    '',
    'INNER SELVES:',
    ...selfLines,
    '',
    'Reply with ONLY a JSON object, no prose, no code fences:',
    '{"selves":[{"id":"<inner self id>","presence":"speak|act|watch|wander|none","actions":"...","speech":"...","tookOver":false,"mood":"...","outfit":"...","location":"...","jealousy":0,"control":0,"memory":"one-line memory or null"}]}',
    'One entry per inner self from the list above — use its exact id. Empty actions/speech when presence is "none".',
  ].join('\n');

  const user = [
    `Character: ${charName}. ${input.charSummary?.trim() ?? ''}`.trim(),
    `User: ${userName}.`,
    '',
    'Recent scene (before the reply):',
    history.trim() || '(start of the scene)',
    '',
    `${charName}'s reply just written (do not change it, do not repeat it):`,
    reply.trim(),
    input.mainFailedToAct ? `\nNote: in this reply ${charName} did not act — hesitated, froze or stayed passive.` : '',
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

const asStr = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * Parses the inner-self writer's JSON and folds it into the prior state.
 * Throws when the reply has no usable JSON (the caller then shows the normal reply).
 */
export function parseInnerReply(
  content: string,
  defs: InnerSelfDef[],
  prior: Record<string, InnerSelfState> | null | undefined,
  cfg: Pick<InnerSelfConfig, 'takeover'>,
): InnerSelfMessageData {
  const raw = extractJsonObject(content);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Inner selves: the model did not return JSON.');
  }
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(obj.selves) ? obj.selves : Array.isArray(obj.posts) ? obj.posts : [];
  const byId = new Map(defs.map((d) => [d.id, d]));
  const byName = new Map(defs.map((d) => [d.name.trim().toLowerCase(), d]));
  const state = initInnerState(defs, prior);
  const posts: InnerSelfPost[] = [];
  const seen = new Set<string>();

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    const idRaw = asStr(e.id);
    const def = byId.get(idRaw) ?? byName.get(idRaw.toLowerCase()) ?? byName.get(asStr(e.name).toLowerCase());
    if (!def || seen.has(def.id)) continue;
    seen.add(def.id);

    const prev = state[def.id];
    const next: InnerSelfState = { ...prev, memories: [...prev.memories] };

    const mood = asStr(e.mood);
    if (mood) next.mood = mood.slice(0, 80);
    const outfit = asStr(e.outfit);
    if (outfit) next.outfit = outfit.slice(0, 120);
    const location = asStr(e.location);
    if (location) next.location = location.slice(0, 120);
    const j = Number(e.jealousy);
    if (Number.isFinite(j)) next.jealousy = clamp(Math.round(j), 0, 100);

    let control = prev.control;
    let tookOver = false;
    if (cfg.takeover) {
      const c = Number(e.control);
      if (Number.isFinite(c)) {
        // slow-building: at most +12 per beat, may fall faster
        const target = clamp(Math.round(c), 0, 100);
        control = target > prev.control ? Math.min(target, prev.control + 12) : Math.max(target, prev.control - 25);
      }
      if (e.tookOver === true && prev.control >= 60) {
        tookOver = true;
        control = Math.max(0, control - 30);
      }
    }
    next.control = clamp(control, 0, 100);

    const memory = asStr(e.memory);
    if (memory && next.memories[next.memories.length - 1] !== memory) {
      next.memories = [...next.memories, memory.slice(0, 200)].slice(-12);
    }
    state[def.id] = next;

    const pRaw = asStr(e.presence).toLowerCase();
    const presence = (PRESENCE_VALUES as string[]).includes(pRaw) ? (pRaw as InnerSelfPost['presence']) : 'none';
    const actions = asStr(e.actions).slice(0, 1200);
    const speech = asStr(e.speech).slice(0, 800);
    if (presence !== 'none' && (actions || speech)) {
      posts.push({
        selfId: def.id,
        name: def.name,
        color: def.color,
        presence,
        actions,
        speech,
        ...(tookOver ? { tookOver: true } : {}),
      });
    }
  }

  return { posts, state };
}

/** One non-streaming request on the `inner` task route → inner posts + updated state. */
export async function generateInner(settings: Settings, input: InnerGenInput): Promise<InnerSelfMessageData> {
  const messages = buildInnerMessages(input);
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.85,
        topP: 0.95,
        maxTokens: Math.min(4000, 1100 + reasoningHeadroom(settings)),
        presencePenalty: 0.2,
        frequencyPenalty: 0.2,
      },
    },
    messages,
    { route: settings.taskRoutes?.inner ?? null },
  );
  return parseInnerReply(res.content, input.defs, input.prior, input.cfg);
}
