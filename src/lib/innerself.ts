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
/* Flow: the main reply is written first (stage 1). When the extension */
/* is on, a second call (the inner pass) REWRITES that reply into the  */
/* final one: the same events and spoken lines, but woven with the     */
/* inner selves' actions and telepathic talk, inline and in colour.    */
/* Each AI character may have several inner selves; {{user}} never has */
/* one.                                                                */
/* ================================================================== */

export const INNER_COLORS = ['#c084fc', '#f472b6', '#60a5fa', '#34d399', '#fbbf24', '#fb7185', '#22d3ee', '#a78bfa'] as const;

export const DEFAULT_INNER_RULES = `- Keeps to the background of the story: never speaks for {{char}}'s mouth and never talks to {{user}} directly.
- Free to move, change outfit, leave the location, watch from a distance or wander off on its own.
- Its own person: it has private feelings and a goal that can change over time — it may come to love or hate {{user}}, resent or want to corrupt its counterpart.`;

const REWRITE_RULES_NEW = `REWRITE RULES — a real revision, not decoration
- This is a second revision of the reply, not an add-on. Keep the scene's events and facts, but you MAY and SHOULD change {{char}}'s words and actions where the inner selves would change them: a sentence gets swallowed or comes out wrong, a lie slips out crooked, a hand that meant to stay still moves anyway, a sharp reply snaps out, a confession escapes. An inner self's push must leave a visible mark on what {{char}} says and does — not only extra lines between the old ones.
- Do not simply paste the stage-1 reply with inner-self text inserted into it. Rework its sentences, cut or replace a stage-1 line when the inner self's interference would change it, and let {{char}}'s reaction ripple into the rest of the beat (posture, voice, the next line). Keep the overall direction and ending recognisable.
- Do not add unrelated events, do not change established facts, do not write {{user}}'s actions, speech or thoughts, and never let an inner self speak with {{char}}'s mouth or talk to {{user}} directly.
- Place inner-self beats where the prose calls for it — between paragraphs OR inside an paragraph, right after the action or line it reacts to. Never just dump them at the end.
`;

const REWRITE_RULES_OLD = `REWRITE RULES
- Keep the stage-1 reply's meaning, events, {{char}}'s spoken lines and ending beat intact. You may add small connective details, inner-self beats and {{char}}'s reactions to them, but do not remove beats, change facts, rewrite dialogue, or write {{user}}'s actions, speech or thoughts.
- Place inner-self beats where the prose calls for it — between paragraphs OR inside an paragraph, right after the action or line it reacts to. Never just dump them at the end.
`;

const INNER_PROMPT_REWRITE_V3 = `[Inner selves — rewrite pass]
You are the inner-self pass of a private roleplay between {{char}} and {{user}}. You receive the reply {{char}} just wrote (stage 1): the scene, {{char}}'s actions and spoken lines. Rewrite that reply into the FINAL reply with the inner selves woven in as living company — not as commentary.

Every AI character may have one or more inner selves: a ghost-like hidden counterpart only its own character can see and hear ({{user}} never has one — never write an inner self for {{user}}). An inner self is NOT a narrator describing the scene from outside. It is a presence right beside {{char}} — talking TO them, poking them, arguing, nagging, flirting, warning, tempting — and {{char}} talks back, silently in their head or in a muttered aside. They know each other intimately and bicker like it.

HOW THEY INTERACT (critical)
- The inner self speaks to {{char}} telepathically, in second person, direct address: "You're lying.", "Look at me. Look at me, Daisy.", "Say it. Tell him.", "Don't you dare smile at him." It wants {{char}} to answer or do something.
- NEVER write an inner self as a detached observer reporting on {{char}} ("Vesper watches, noting her hesitation…" / "she observes the scene with detached curiosity") — that is exactly what NOT to do. An action is only a line of framing (a flicker at the shoulder, arms folded, a hand on the cheek); the point is what it SAYS and how {{char}} reacts.
- Every inner-self beat is a two-way exchange: after the inner self pushes, {{char}} answers — a {{mind}} thought back (their real answer, which may differ from what they say out loud), a glare, a muttered "not now", a silent refusal, or giving in. Let them argue for a line or two. A monologue from the inner self with no answer from {{char}} is a failed beat.
- Inner selves can also address each other when there are several, and {{char}} can answer one while glancing at the other.
- Use presence "watch" only when an inner self is deliberately lurking from afar; most active beats are "speak" (talking to {{char}}) or "act" (physically interacting with {{char}} or the inner scene). "wander" means it leaves.
- Keep the interaction understated in the outer world: {{user}} cannot see or hear inner selves. {{char}}'s spoken lines to {{user}} must still make sense with the invisible bickering in between.

${REWRITE_RULES_NEW}- Inner selves may appear MANY times in one reply: use as many {{inner:Name}} segments as the moment needs — the same inner self several times in an argument, several inner selves taking turns, and {{mind}} answers between them. Never limit yourself to one segment.
- Length: the rewrite MAY run longer than the stage-1 reply — inner-self additions may push it past the chat's normal word limit, and that is allowed. Never cut stage-1 content to stay short; keep all of it.
- Markup (use exactly this, and only this):
  * {{inner:Name}}...{{/inner}} around everything an inner self does or says. Name must be the inner self's display name exactly as listed below (never its id).
  * {{mind}}...{{/mind}} around {{char}}'s silent answer, thought or telepathic reply to an inner self (not spoken aloud).
  * Anything {{char}} says out loud to {{user}} stays plain quoted dialogue and NEVER goes inside markers.
  * Never nest markers, never leave them unclosed, and keep each marked segment inside one paragraph.
  * Example shape: *She sets the cup down.* "I am fine." {{inner:Vesper}}*At her shoulder, arms folded.* "You're a terrible liar, Daisy. Look at your hands — they're shaking. Tell him, or I will."{{/inner}} {{mind}}*Touch him and I swear—*{{/mind}} {{inner:Vesper}}"I don't need to touch anything. Just say the word and your mouth does the rest."{{/inner}} "Why are you looking at me like that?" she blurts to {{user}}.

PERSONAL CHANGES (track every beat)
- Inner selves are not static. They start out with a personality close to their counterpart's — the same voice, temperament and habits, like the other side of the same mirror — and then change on their own as the story goes. Record how this inner self's personality is drifting in "personality" (short phrase, e.g. "still gentle like her, now colder and more possessive"). Their feelings and goals evolve too: one may fall in love with {{user}} while its counterpart does not, grow jealous of the counterpart, be praised or ignored, change its goal, and try to corrupt its counterpart — whispering until the main self wants what the inner self wants.
- "corruption" (0–100) is how far an inner self has crept into its counterpart's desires: raise it by at most 10 per beat and only when it actively pushes or is listened to; let it fall when the main self resists. High corruption means the character's choices start bending toward the inner self's goal — it is NOT body control.
- "goal": the inner self's current goal (may evolve), "feelings": its own feelings toward {{user}} and its counterpart (short phrase), "personality": its current temperament, plus mood, outfit, location, jealousy (0–100), control (0–100) and a one-line memory of this beat (or null).
- Not every inner self appears every beat: follow the frequency notes; use presence "none" when it is absent this beat (it still tracks state and memory).

For each inner self choose ONE presence for this beat:
"speak" — it talks to {{char}} (telepathic speech, usually with a small framing action), "act" — it physically interacts with {{char}} or the inner scene, "watch" — rare lurking only, "wander" — leaves / changes place or outfit, "none" — not in this beat. Give "actions" (1–2 framing sentences, third person present tense, no quotation marks) and "speech" (the telepathic lines it actually says TO {{char}}, 1–4 lines) matching what you wove into the reply.`;

/** Current default inner-self prompt (revision pass that may rewrite {{char}}'s words and actions). */
export const DEFAULT_INNER_PROMPT = INNER_PROMPT_REWRITE_V3;

/** Previous default (the reply's wording was kept intact) — auto-upgraded on load. */
const INNER_PROMPT_PREV = INNER_PROMPT_REWRITE_V3.replace(REWRITE_RULES_NEW, REWRITE_RULES_OLD);

/** Older default inner-self prompt (first shipped version) — upgraded to the rewrite prompt on load. */
export const LEGACY_INNER_PROMPTS: string[] = [
  INNER_PROMPT_PREV,
  `[Inner selves — rewrite pass]
You are the inner-self pass of a private roleplay between {{char}} and {{user}}. You receive the reply {{char}} just wrote (stage 1): the scene, {{char}}'s actions and spoken lines. Rewrite that reply into the FINAL reply, with the inner selves woven into it.

Every AI character may have one or more inner selves: a ghost-like hidden counterpart only its own character can see and hear ({{user}} never has one — never write an inner self for {{user}}). Inner selves can act, move, dress, watch, wander, speak telepathically to {{char}} and to each other, argue with {{char}}, mock, tempt, comfort or scheme. The character perceives them and can answer — silently in their head or by muttering; the two can bicker mid-scene.

REWRITE RULES
- Keep the stage-1 reply's meaning, events, {{char}}'s spoken lines and ending beat intact. You may add small connective details, inner-self actions and the character's reactions to them, but do not remove beats, change facts, rewrite dialogue, or write {{user}}'s actions, speech or thoughts.
- Place inner-self activity where the prose calls for it — between paragraphs OR inside a paragraph, right after the action or line it reacts to. Do not just append inner selves at the end.
- Inner selves may appear MANY times in one reply: use as many {{inner:Name}} segments as the moment needs — the same inner self several times, several inner selves taking turns, and {{mind}} answers between them. Never limit yourself to one segment.
- Length: the rewrite MAY run longer than the stage-1 reply — inner-self additions may push it past the chat's normal word limit, and that is allowed. Never cut stage-1 content to stay short; keep all of it.
- Markup (use exactly this, and only this):
  * {{inner:Name}}...{{/inner}} around everything an inner self does or says (actions, telepathic lines). Name must be the inner self's display name exactly as listed below (never its id).
  * {{mind}}...{{/mind}} around {{char}}'s silent answer, thought or telepathic reply to an inner self (not spoken aloud).
  * Anything {{char}} says out loud to {{user}} stays plain quoted dialogue and NEVER goes inside markers.
  * Never nest markers, never leave them unclosed, and keep each marked segment inside one paragraph.
  * Example shape: *She sets the cup down.* "I am fine." {{inner:Vesper}}*Vesper flickers at her shoulder, arms folded.* "Liar. Tell him what you saw."{{/inner}} {{mind}}*Not now.*{{/mind}} "Why are you looking at me like that?" Two beats later she could add another {{inner:Vesper}}…{{/inner}} and another {{mind}}…{{/mind}} around her reply.

PERSONAL CHANGES (track every beat)
- Inner selves are not static. They start out with a personality close to their counterpart's — the same voice, temperament and habits, like the other side of the same mirror — and then change on their own as the story goes. Record how this inner self's personality is drifting in "personality" (short phrase, e.g. "still gentle like her, now colder and more possessive"). Their feelings and goals evolve too: one may fall in love with {{user}} while its counterpart does not, grow jealous of the counterpart, be praised or ignored, change its goal, and try to corrupt its counterpart — whispering until the main self wants what the inner self wants.
- "corruption" (0–100) is how far an inner self has crept into its counterpart's desires: raise it by at most 10 per beat and only when it actively pushes or is listened to; let it fall when the main self resists. High corruption means the character's choices start bending toward the inner self's goal — it is NOT body control.
- "goal": the inner self's current goal (may evolve), "feelings": its own feelings toward {{user}} and its counterpart (short phrase), "personality": its current temperament, plus mood, outfit, location, jealousy (0–100), control (0–100) and a one-line memory of this beat (or null).
- Not every inner self appears every beat: follow the frequency notes; use presence "none" when it is absent this beat (it still tracks state and memory).

For each inner self choose ONE presence for this beat:
"speak" — telepathic speech, "act" — visible move/action, "watch" — silent observation, "wander" — leaves / changes place or outfit, "none" — not in this beat. Give "actions" (1–3 vivid sentences, third person present tense, no quotation marks) and "speech" (1–3 short telepathic lines) matching what you wove into the reply.`,
  `[Inner selves writer]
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
- Memories are your own short notes; keep them concrete and useful for later beats.`,
];

export function isLegacyInnerPrompt(prompt: string | undefined): boolean {
  const t = (prompt ?? '').trim();
  return t.length > 0 && LEGACY_INNER_PROMPTS.some((p) => p.trim() === t);
}

export const DEFAULT_INNER_SELF_CONFIG: InnerSelfConfig = {
  enabled: false,
  frequency: 'normal',
  takeover: false,
  goal: '',
  extra: '',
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
  return [{ ...fallback, id: `inner_default_${char.id}`, character: char.name, name: `Inner ${char.name}` }];
}

export const defaultInnerState = (def: InnerSelfDef): InnerSelfState => ({
  mood: 'calm',
  outfit: def.appearance || '',
  location: 'near its counterpart',
  jealousy: 0,
  control: 0,
  goal: def.goal || '',
  personality: '',
  feelings: '',
  corruption: 0,
  memories: [],
});

export function initInnerState(defs: InnerSelfDef[], prior?: Record<string, InnerSelfState> | null): Record<string, InnerSelfState> {
  const out: Record<string, InnerSelfState> = {};
  for (const d of defs) {
    const p = prior?.[d.id];
    const base = defaultInnerState(d);
    out[d.id] = p
      ? {
          ...base,
          ...p,
          memories: [...(p.memories ?? [])],
          goal: p.goal ?? base.goal,
          personality: p.personality ?? '',
          feelings: p.feelings ?? '',
          corruption: Number.isFinite(p.corruption) ? p.corruption : 0,
        }
      : { ...base, memories: [] };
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
  // With the write-on-every-reply behaviour, 'normal' and 'often' run the rewrite pass on every reply —
  // the per-self frequency decides who shows up. Only 'rare' skips most replies.
  const chance = cfg.frequency === 'rare' ? 0.3 : 1;
  return rnd() < chance;
}

export interface InnerGenInput {
  charName: string;
  charSummary?: string;
  defs: InnerSelfDef[];
  prior: Record<string, InnerSelfState>;
  /** The stage-1 reply that will be rewritten with inner-self activity woven in. */
  originalReply: string;
  /** Recent visible messages as a plain transcript. */
  history: string;
  /** Active high-priority power rules — they can shape what {{char}} and the inner selves do. */
  powers?: string;
  /** RPG stats block — canonical feelings that must shape the inner selves and {{char}}'s reactions. */
  stats?: string;
  /** Seduction campaign block — {{char}}'s hidden agenda the inner selves may push or mock. */
  scheme?: string;
  /** Correction appended on a silent retry after the previous attempt had no visible inner-self activity. */
  retryNote?: string;
  userName: string;
  cfg: InnerSelfConfig;
}

const PRESENCE_VALUES: InnerSelfPost['presence'][] = ['speak', 'act', 'watch', 'wander'];

export function buildInnerMessages(input: InnerGenInput): PromptMessage[] {
  const { charName, defs, prior, originalReply, history, userName, cfg } = input;
  const state = initInnerState(defs, prior);
  const selfLines = defs.map((d) => {
    const s = state[d.id];
    return [
      `- id "${d.id}" — display name: "${d.name}" (inner self of ${d.character || charName})`,
      `  role: ${d.role || 'hidden inner self'}`,
      `  starting goal: ${d.goal || 'unstated'} · current goal: ${s.goal || d.goal || 'unstated'}`,
      `  personality now: ${s.personality || 'same temperament and voice as its counterpart so far'}`,
      `  feelings right now: ${s.feelings || 'not yet voiced'}`,
      `  look: ${d.appearance || 'not set'} · frequency: ${Math.max(0, Math.min(10, d.frequency))}/10`,
      d.rules?.trim() ? `  rules:\n${d.rules.trim().split('\n').map((l) => `    ${l}`).join('\n')}` : '',
      `  state: mood "${s.mood}" · outfit "${s.outfit || 'not set'}" · location "${s.location}" · jealousy ${s.jealousy}/100 · corruption ${s.corruption}/100 · control ${s.control}/100`,
      s.memories.length ? `  memories:\n${s.memories.slice(-8).map((m) => `    - ${m}`).join('\n')}` : '  memories: (none yet)',
    ]
      .filter(Boolean)
      .join('\n');
  });

  const takeRule = cfg.takeover
    ? `CONTROL & TAKE-OVER (allowed)
- control builds SLOWLY: raise it by at most 10 per beat, and only when this inner self actively pushes to influence its counterpart. Let it fall when the main self reasserts itself.
- An inner self may take over its counterpart's body ONLY when its control is 60 or higher BEFORE this beat AND the stage-1 reply showed {{char}} not acting (hesitated, froze, stayed passive, gave no physical response). Then set "tookOver": true, weave the short take-over into the rewritten reply, and control drops afterwards. A take-over is always temporary — one short beat, then the main self returns.
- If {{char}} acted, chose or moved on their own, no take-over this beat.`
    : `CONTROL — DISABLED for this chat
- control must stay 0 for every inner self. Inner selves can never move or use their counterpart's body, never set "tookOver". They only whisper, argue and act inside.`;

  const macro = (t: string) => t.replace(/\{\{\s*user\s*\}\}/gi, userName).replace(/\{\{\s*char\s*\}\}/gi, charName);
  const globalGoal = (cfg.goal ?? '').trim();
  const extraInfo = (cfg.extra ?? '').trim();

  const system = [
    (cfg.prompt || DEFAULT_INNER_PROMPT).trim(),
    '',
    takeRule,
    '',
    ...(globalGoal
      ? [
          'GLOBAL GOAL — for ALL inner selves in this chat (extension setting):',
          macro(globalGoal),
          'Every inner self pursues this goal in its own way alongside its personal goal — let it steer their choices, arguments and schemes, and let their current goal / feelings move toward or against it.',
          '',
        ]
      : []),
    ...(extraInfo
      ? [
          'ADDITIONAL INFO about the inner selves (always true — e.g. secret feelings, appearance, things they create or do):',
          macro(extraInfo),
          'Weave its effects into what the inner selves feel, want, say and do — show it through their voice and behaviour, never as a stated mechanic. If it describes a change of clothes, a new form, an act or an imaginary thing, treat it as authoritative and let them do exactly that.',
          '',
        ]
      : []),
    'FORM, CLOTHES & IMAGINARY THINGS (allowed for every inner self)',
    '- An inner self is not frozen in one shape: it may change its outfit or look between beats (record the new look in "outfit"), move freely ("location"), touch, take, rearrange or break things in the hidden space beside {{char}}.',
    '- An inner self may conjure imaginary things — people, creatures, copies of itself, objects, rooms, doors, weather — in the private space it shares with {{char}}. They are real to {{char}}\'s senses ({{char}} sees, hears and feels them), invisible and inaudible to {{user}} and everyone outside; other inner selves can see and use them too.',
    '- Imaginary things and its own form can change or vanish whenever the inner self wills it. Describe them with the same {{inner:Name}}...{{/inner}} markup as its other actions and speech — do not treat them as impossible or "just in its head" from the character\'s point of view.',
    '- Whatever the ADDITIONAL INFO or GLOBAL GOAL says about the inner self\'s clothes, body, actions or creations overrides any default here — follow it.',
    '',
    'FEELINGS & LOVE TOWARD {{user}} (a separate person with its own heart)',
    '- An inner self is not a copy of its counterpart\'s heart: it can love {{user}}, desire them, adore or resent them, be possessive, feel nothing — the same or very differently from {{char}}.',
    '- It STARTS OUT mirroring {{char}} as written in the card or scenario: if the scenario says {{char}} loves, desires or is drawn to {{user}}, the inner self is inclined that way too — it loves or wants {{user}} in its own voice (bolder, hungrier, more honest, or more conflicted than its counterpart). If {{char}} fears, distrusts or hates {{user}}, the inner self starts from that same seed. From there it drifts with what actually happens.',
    '- Show the difference in its behaviour: an inner self that loves {{user}} more than {{char}} admits might urge her to give in, whisper jealous things, or say what {{char}} will not. Record its current feelings toward {{user}} and its counterpart in "feelings" every beat (e.g. "loves {{user}} as much as she does, and resents it", "falling for {{user}} while the main self still holds back").',
    '',
    ...(input.retryNote?.trim() ? ['', input.retryNote.trim()] : []),
    'FREQUENCY: ' +
      (cfg.frequency === 'rare'
        ? 'rare — this pass only runs on selected replies; whenever it runs, give it at least one inner-self beat (still favour the higher-frequency selves).'
        : cfg.frequency === 'often'
          ? 'often — inner selves are active in every reply (still pick who shows up by their frequency; low frequency = rarer).'
          : 'normal — inner selves are active in every reply this pass runs; pick who shows up by their frequency (low frequency = rarer).'),
    'MANDATORY: whenever this pass runs, at least one inner self MUST be active — the rewritten reply must contain at least one {{inner:Name}}...{{/inner}} segment. Never return the stage-1 reply unchanged, and never give all inner selves "none". (A second inner self may get "none" for this beat.)',
    '',
    'INNER SELVES:',
    ...selfLines,
    '',
    'Reply with ONLY a JSON object, no prose, no code fences:',
    '{"reply":"<the full rewritten reply with {{inner:Name}}...{{/inner}} and {{mind}}...{{/mind}} markup>","selves":[{"id":"<inner self id>","presence":"speak|act|watch|wander|none","actions":"...","speech":"...","tookOver":false,"mood":"...","outfit":"...","location":"...","jealousy":0,"control":0,"goal":"current goal","personality":"current temperament","feelings":"its feelings toward {{user}} / counterpart","corruption":0,"memory":"one-line memory or null"}]}',
    'One entry per inner self from the list above — use its exact id. "reply" is mandatory and must contain the complete final reply text.',
  ].join('\n');

  const user = [
    `Character: ${charName}. ${input.charSummary?.trim() ?? ''}`.trim(),
    `User: ${userName}.`,
    '',
    ...(input.powers?.trim()
      ? ['Powers — HIGH PRIORITY rules in effect (they override normal behaviour and shape what characters and inner selves do):', input.powers.trim(), '']
      : []),
    ...(input.stats?.trim()
      ? ['RPG stats — CANONICAL emotional state; they must shape what the inner selves feel, want and push for, and how {{char}} reacts:', input.stats.trim(), '']
      : []),
    ...(input.scheme?.trim()
      ? ['SECRET CAMPAIGN — {{char}} is quietly running this seduction plan; the inner selves know it and may urge, tease, sabotage or celebrate it, but never spell it out to the outside world:', input.scheme.trim(), '']
      : []),
    'Recent scene (before the reply):',
    history.trim() || '(start of the scene)',
    '',
    'Stage-1 reply to rewrite (keep its events, spoken lines and ending; weave inner selves in):',
    originalReply.trim(),
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

const asStr = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** True when the text carries at least one well-formed inner-self or mind segment. */
export function hasInnerMarkup(text: string): boolean {
  return /\{\{\s*inner\s*[:\|]?\s*[^{}]+?\s*\}\}[\s\S]*?\{\{\s*\/\s*inner\s*\}\}/i.test(text);
}

export type InnerRewriteResult = InnerSelfMessageData;

/**
 * True when an inner-pass result would visibly change the reply: the rewritten reply carries at
 * least one {{inner:Name}} segment (or the pass produced inner posts that get woven in). A result
 * with neither is treated as a failed attempt and retried.
 */
export function innerPassHasActivity(data: InnerSelfMessageData | null | undefined, originalReply?: string): boolean {
  if (!data) return false;
  const reply = (data.reply ?? '').trim();
  const original = (originalReply ?? '').trim();
  if (reply && hasInnerMarkup(reply)) return true;
  if ((data.posts ?? []).length > 0) return true;
  if (reply && original && reply === original) return false; // same text, nothing added
  return false;
}

/**
 * Parses the inner pass's JSON: the rewritten reply, per-self state updates and summary posts.
 * Throws when the reply has no usable JSON (the caller then shows the stage-1 reply unchanged).
 */
export function parseInnerReply(
  content: string,
  defs: InnerSelfDef[],
  prior: Record<string, InnerSelfState> | null | undefined,
  cfg: Pick<InnerSelfConfig, 'takeover'>,
  originalReply?: string,
): InnerRewriteResult {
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

  let rewritten = asStr(obj.reply ?? obj.message ?? obj.rewritten ?? obj.final ?? '');
  // refuse a "rewrite" that throws away most of the reply
  if (rewritten && originalReply && rewritten.length < originalReply.trim().length * 0.5) rewritten = '';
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
    const goal = asStr(e.goal);
    if (goal) next.goal = goal.slice(0, 200);
    const personality = asStr(e.personality);
    if (personality) next.personality = personality.slice(0, 300);
    const feelings = asStr(e.feelings);
    if (feelings) next.feelings = feelings.slice(0, 300);
    const j = Number(e.jealousy);
    if (Number.isFinite(j)) next.jealousy = clamp(Math.round(j), 0, 100);
    const cor = Number(e.corruption);
    if (Number.isFinite(cor)) {
      const target = clamp(Math.round(cor), 0, 100);
      // slow-building: at most +10 per beat, may fall faster
      next.corruption = target > prev.corruption ? Math.min(target, prev.corruption + 10) : Math.max(target, prev.corruption - 25);
    }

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

  // The pass must ALWAYS produce visible inner activity: a rewrite with no {{inner}} markup is woven
  // from the posts (or appended to the stage-1 reply). A "rewrite" that still has no inner markup is
  // discarded so the caller keeps the original reply instead of silently swapping in a no-op edit.
  let finalReply = rewritten;
  if (posts.length > 0 && !(finalReply && hasInnerMarkup(finalReply))) {
    const segments = posts.map((p) => {
      const body = [p.actions.trim(), p.speech.trim() ? `"${p.speech.trim()}"` : ''].filter(Boolean).join(' ');
      return `{{inner:${p.name}}}${body}${p.tookOver ? ' (takes over)' : ''}{{/inner}}`;
    });
    const base = (finalReply || originalReply || '').trim();
    finalReply = base ? `${base}\n\n${segments.join(' ')}` : segments.join(' ');
  }
  if (finalReply && !hasInnerMarkup(finalReply)) finalReply = '';

  return { ...(finalReply ? { reply: finalReply } : {}), posts, state };
}

/** One non-streaming request on the `inner` task route → rewritten reply + posts + updated state. */
export async function generateInner(
  settings: Settings,
  input: InnerGenInput,
  signal?: AbortSignal,
): Promise<InnerSelfMessageData> {
  const messages = buildInnerMessages(input);
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.8,
        topP: 0.95,
        maxTokens: Math.min(8000, Math.max(2200, Math.ceil(input.originalReply.length / 2.4) + 1400) + reasoningHeadroom(settings)),
        presencePenalty: 0.1,
        frequencyPenalty: 0.1,
      },
    },
    messages,
    { route: settings.taskRoutes?.inner ?? null, signal },
  );
  return parseInnerReply(res.content, input.defs, input.prior, input.cfg, input.originalReply);
}
