import type { Character, PromptMessage, Settings, ThoughtsConfig } from '../types';
import { generateReply, reasoningHeadroom } from './llm';

/**
 * Thoughts extension — a short private thought bubble under each reply: what {{char}} is really
 * thinking, written silently in a second (fast, small) call on the `thoughts` task route.
 * Uses the character card and the user's persona profile, so the thoughts stay in-voice.
 */

export const DEFAULT_THOUGHTS_PROMPT = `[Private thoughts]
You write the private thoughts of {{char}} at this exact moment in a private roleplay with {{user}}.
You get {{char}}'s profile (description, personality, scenario), {{user}}'s profile, the recent scene and the reply {{char}} just gave.
Write what {{char}} is thinking right now — the honest, unfiltered inner monologue behind what they said and did.

RULES
- First person, present tense, in {{char}}'s own voice and vocabulary (match their age, background, mood and the card's style).
- It is a thought, not narration: no action beats or asterisks for outer actions, no dialogue quotes, no "she thinks" labels, no meta commentary.
- Let it reveal what they really feel under the surface: doubts, wants, embarrassment, plans, small observations about {{user}}, secrets they would not say aloud. It may contradict what they just said out loud.
- If an inner self was active in the reply, the thoughts may include {{char}}'s reaction to it.
- Stay strictly in character and consistent with the card and the story so far; never write {{user}}'s thoughts.
- Formatting: minimal — plain text with at most *italics* or **bold** for emphasis. No headings, no lists, no code, and no quotation marks around the thought.
- HARD LIMIT: at most {maxWords} words (aim for 40–{maxWords} words, one short paragraph).`;

export const DEFAULT_THOUGHTS: ThoughtsConfig = {
  enabled: false,
  maxWords: 100,
  historyMessages: 5,
  prompt: DEFAULT_THOUGHTS_PROMPT,
};

/** Recent messages sent with a thoughts request (clamped). */
export function clampThoughtsHistory(n: number | undefined): number {
  const v = Math.round(Number(n) || 5);
  return Math.max(1, Math.min(20, v));
}

export interface ThoughtsInput {
  charName: string;
  /** Character profile bits that shape the voice. */
  charDescription?: string;
  charPersonality?: string;
  charScenario?: string;
  userName: string;
  /** User persona profile — the "profile" the thoughts are written against. */
  userDescription?: string;
  /** Recent scene before the reply, as a transcript. */
  history: string;
  /** The reply just given (final text). */
  reply: string;
  /** Always-true world setting (active worlds + constant card lore) so thoughts respect the setting. */
  worldSetting?: string;
  /** Active high-priority power rules — they can change what the character thinks and feels. */
  powers?: string;
  /** RPG stats block — canonical feelings; the thought must match these values. */
  stats?: string;
  /** Seduction campaign block — the hidden agenda behind the current mood. */
  scheme?: string;
  maxWords: number;
  prompt: string;
}

const clampWords = (n: number): number => {
  const v = Math.round(Number(n) || 100);
  return Math.max(15, Math.min(400, v));
};

export function buildThoughtsMessages(input: ThoughtsInput): PromptMessage[] {
  const maxWords = clampWords(input.maxWords);
  const prompt = (input.prompt || DEFAULT_THOUGHTS_PROMPT).replace(/\{maxWords\}/g, String(maxWords));
  const system = prompt
    .replace(/\{\{char\}\}/g, input.charName)
    .replace(/\{\{user\}\}/g, input.userName);
  const lines: string[] = [];
  lines.push(`Character: ${input.charName}`);
  if (input.charDescription?.trim()) lines.push(`${input.charName}'s description: ${input.charDescription.trim().slice(0, 1200)}`);
  if (input.charPersonality?.trim()) lines.push(`${input.charName}'s personality: ${input.charPersonality.trim().slice(0, 800)}`);
  if (input.charScenario?.trim()) lines.push(`Scenario: ${input.charScenario.trim().slice(0, 800)}`);
  lines.push('');
  lines.push(`User: ${input.userName}${input.userDescription?.trim() ? ` — ${input.userDescription.trim().slice(0, 800)}` : ''}`);
  lines.push('');
  if (input.worldSetting?.trim()) {
    lines.push('World setting (always true in this story):');
    lines.push(input.worldSetting.trim());
    lines.push('');
  }
  if (input.powers?.trim()) {
    lines.push('Powers — HIGH PRIORITY rules in effect (they override normal behaviour and shape what characters think and feel):');
    lines.push(input.powers.trim());
    lines.push('');
  }
  if (input.stats?.trim()) {
    lines.push('RPG stats — CANONICAL emotional state (the thought must match these values — never contradict a high or low meter):');
    lines.push(input.stats.trim());
    lines.push('');
  }
  if (input.scheme?.trim()) {
    lines.push('Hidden campaign ({{char}} is secretly running this seduction plan — let the thought show its pull, longing or cold calculation, without naming tactics or numbers):');
    lines.push(input.scheme.trim());
    lines.push('');
  }
  lines.push('Recent scene (before the reply):');
  lines.push(input.history.trim() || '(start of the scene)');
  lines.push('');
  lines.push(`${input.charName}'s reply just given:`);
  lines.push(input.reply.trim());
  lines.push('');
  lines.push(`Write ${input.charName}'s private thoughts now — plain text, at most ${maxWords} words.`);
  return [
    { role: 'system', content: system },
    { role: 'user', content: lines.join('\n') },
  ];
}

/**
 * Cleans the model's answer into a thought paragraph and hard-enforces the word cap.
 * Strips code fences, a leading "Thoughts:" label, and wrapping quotes/asterisks.
 */
export function parseThoughts(content: string, maxWords = 100): string {
  let t = (content ?? '').trim();
  if (!t) return '';
  const fence = t.match(/^```[a-z0-9-]*\n([\s\S]*?)\n```$/i);
  if (fence) t = fence[1].trim();
  // a leading label like "Daisy's thoughts:", "Thoughts:" or "**Thoughts:**"
  t = t.replace(/^\s*(?:\*\*|__)?[^:\n]{0,40}?\bthoughts?\b\s*:\s*(?:\*\*|__)?\s*/i, '');
  // wrapping matching quotes / asterisks / markdown emphasis around the whole thing
  for (let i = 0; i < 3; i++) {
    const before = t;
    t = t.replace(/^["“](.*)["”]$/s, '$1').replace(/^\*(.*)\*$/s, '$1').replace(/^_(.*)_$/s, '$1').trim();
    if (t === before) break;
  }
  t = t.replace(/\s+/g, ' ').trim();
  const words = t.split(' ').filter(Boolean);
  const cap = Math.max(1, Math.min(400, Math.round(Number(maxWords) || 100)));
  if (words.length > cap) t = `${words.slice(0, cap).join(' ')}…`;
  return t;
}

/**
 * Minimal markdown for thoughts: escapes all HTML, then turns **bold** into <strong> and
 * *italic* / _italic_ into <em>. Nothing else is interpreted (no links, headings or lists).
 */
export function formatThoughtsHtml(text: string): string {
  const esc = (text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.?[^_\n]*?)__/g, '<em>$1</em>')
    .replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_([^_\n]+?)_(?![_\w])/g, '$1<em>$2</em>');
}

/**
 * The always-true setting for the thoughts prompt: active worlds (description + always-on entries +
 * keyword entries that fire in the scene) and the card's own constant / keyword lore entries.
 */
export function worldSettingForThoughts(
  settings: Pick<Settings, 'worlds' | 'activeWorldIds'>,
  char: Pick<Character, 'lorebook'> | undefined,
  sceneText: string,
): string {
  const lines: string[] = [];
  const corpus = (sceneText ?? '').toLowerCase();
  const hits = (keys: string[]) => keys.some((k) => k.trim().length > 0 && corpus.includes(k.trim().toLowerCase()));

  const worlds = (settings.worlds ?? []).filter((w) => (settings.activeWorldIds ?? []).includes(w.id));
  for (const w of worlds) {
    const parts: string[] = [];
    if (w.description?.trim()) parts.push(w.description.trim());
    for (const e of w.entries ?? []) {
      if (!e || e.enabled === false || !e.content?.trim()) continue;
      if (e.constant || hits(e.keys ?? [])) parts.push(e.content.trim());
    }
    if (parts.length > 0) lines.push(`${w.name.trim() || 'World'}: ${parts.join(' ')}`);
  }

  const lore = char?.lorebook?.entries ?? [];
  const cardParts = lore
    .filter((e) => e && e.enabled !== false && e.content?.trim() && (e.constant || hits(e.keys ?? [])))
    .map((e) => e.content.trim());
  if (cardParts.length > 0) lines.push(cardParts.join(' '));
  return lines.join('\n').slice(0, 4000);
}

/** One small non-streaming request on the `thoughts` task route → the thought text. */
export async function generateThoughts(settings: Settings, input: ThoughtsInput, signal?: AbortSignal): Promise<string> {
  const maxWords = clampWords(input.maxWords);
  const messages = buildThoughtsMessages({ ...input, maxWords });
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.85,
        topP: 0.95,
        maxTokens: Math.min(1200, 260 + maxWords * 4 + reasoningHeadroom(settings)),
        presencePenalty: 0.15,
        frequencyPenalty: 0.15,
      },
    },
    messages,
    { route: settings.taskRoutes?.thoughts ?? null, signal },
  );
  const text = parseThoughts(res.content, maxWords);
  if (!text) throw new Error('The model returned no thoughts.');
  return text;
}

/** Convenience for callers holding the full character card. */
export function thoughtsInputFrom(
  char: Pick<Character, 'name' | 'description' | 'personality' | 'scenario'>,
  userName: string,
  userDescription: string,
  history: string,
  reply: string,
  cfg: Pick<ThoughtsConfig, 'maxWords' | 'prompt'>,
): ThoughtsInput {
  return {
    charName: char.name,
    charDescription: char.description,
    charPersonality: char.personality,
    charScenario: char.scenario,
    userName,
    userDescription,
    history,
    reply,
    maxWords: cfg.maxWords,
    prompt: cfg.prompt,
  };
}
