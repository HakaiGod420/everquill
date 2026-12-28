import type { Character, PromptMessage, Settings } from '../types';
import { applyMacros } from './macros';
import { generateReply, reasoningHeadroom } from './llm';

/**
 * AI greeting writer: drafts an opening message (first message / alternate greeting) for a character.
 * The whole card goes into the prompt — description, personality, scenario, character notes, example
 * dialogue, post-history instructions, the OTHER openings as style references (original card openings are
 * preferred; AI-written ones are skipped so the model doesn't copy itself), the card author's first
 * message as ESTABLISHED CANON new openings must stay consistent with, and the player's own wish.
 */

export type GreetingTarget = 'first' | 'new' | number; // number = index in alternateGreetings

export interface GreetingInput {
  char: Character;
  userName: string;
  /** The player's wish: what should happen in this opening (may be empty → model invents one). */
  idea: string;
  target: GreetingTarget;
  /** Soft max words for the greeting (default 600). */
  maxWords?: number;
}

/** Every opening the card already has, except the slot being rewritten. */
export function otherOpenings(char: Character, target: GreetingTarget): string[] {
  const list: string[] = [];
  if (target !== 'first' && char.firstMes.trim()) list.push(char.firstMes.trim());
  char.alternateGreetings.forEach((g, i) => {
    if (target !== i && g.trim()) list.push(g.trim());
  });
  return list;
}

/** Texts of openings the AI writer produced for this card (see Character.aiOpenings). */
export function aiOpeningSet(char: Character): Set<string> {
  return new Set((char.aiOpenings ?? []).map((s) => (s ?? '').trim()).filter(Boolean));
}

/** Openings written by the card author (not by the AI writer), in card order, minus the slot being rewritten. */
export function originalOpenings(char: Character, target: GreetingTarget): string[] {
  const ai = aiOpeningSet(char);
  return otherOpenings(char, target).filter((o) => !ai.has(o));
}

/**
 * The story's canon opening: the card author's first message, when it exists, was not AI-written and is
 * not the slot being rewritten. New openings — especially ones that take place "later" — treat its facts
 * (dates, who met whom how, names, events) as established and build on them instead of contradicting them.
 */
export function canonOpening(char: Character, target: GreetingTarget): string | null {
  if (target === 'first') return null;
  const text = char.firstMes.trim();
  if (!text) return null;
  return aiOpeningSet(char).has(text) ? null : text;
}

export function buildGreetingPrompt(input: GreetingInput): { messages: PromptMessage[]; maxWords: number } {
  const { char } = input;
  const user = input.userName.trim() || 'Traveler';
  const ctx = { char: char.name, user };
  const sub = (t: string) => applyMacros(t, ctx).trim();
  const maxWords = Math.max(200, Math.min(1200, Math.round(input.maxWords ?? 600)));

  const card: string[] = [`Name: ${char.name}`];
  if (char.tags?.length) card.push(`Tags: ${char.tags.join(', ')}`);
  const add = (label: string, value: string) => {
    const v = value.trim();
    if (v) card.push(`## ${label}\n${v}`);
  };
  add('Description', sub(char.description));
  add('Personality', sub(char.personality));
  add('Scenario', sub(char.scenario));
  add('Character system prompt / notes', sub(char.systemPrompt));
  add('Post-history instructions', sub(char.postHistoryInstructions));
  add('Example dialogue — follow this voice and formatting', sub(char.mesExample));
  add('Notes from the card author', sub(char.creatorNotes));

  // Style examples: the card author's own openings first — openings written by this AI helper are left
  // out (they'd teach the model to copy itself). Only if nothing original is left do we use them.
  const ai = aiOpeningSet(char);
  const others = otherOpenings(char, input.target);
  const originals = others.filter((o) => !ai.has(o));
  const examples = originals.length > 0 ? originals : others;
  const examplesText = examples.length
    ? examples.map((o, i) => `--- Opening ${i + 1} ---\n${sub(o)}`).join('\n\n')
    : "(none — this is the card's only opening so far)";
  const examplesNote =
    originals.length > 0
      ? 'EXISTING ORIGINAL OPENINGS — style reference only (separate alternates of this chat written by the card author; match their voice, formatting and length, but do not copy or continue them):'
      : 'EXISTING OPENINGS — style reference only (all openings so far were written by an AI helper; treat them as a loose style guide only and write something fresh):';
  const canon = canonOpening(char, input.target);
  const idea = input.idea.trim();

  const canonBlock = canon
    ? [
        '',
        "ESTABLISHED CANON — the card author's first message. This is what actually happened at the start of this story: treat every concrete fact in it as true (what happened, when — dates, times, seasons — where, who was there, how these two met or already know each other, names, relationships, injuries, objects, promises).",
        sub(canon),
        'Your new opening must stay consistent with this canon. It may show a different moment (earlier, later, or another angle on the same events), but it must not contradict, undo or reset what the canon establishes. If the player\'s wish places this opening later ("weeks after", "after some time", "the next morning"), the canon events have already happened and time has passed since — carry their consequences forward naturally and use the correct facts from the canon (names, dates, what was said or done). Only rewrite canon events when the player explicitly asks for a different version.',
      ]
    : [];

  const system = [
    `You write greeting messages (opening messages) for the character ${char.name} in a private text roleplay with ${user}. A greeting is the very first message ${char.name} sends when a new chat starts: it must stand alone, open a scene in the present moment and invite ${user} to reply.`,
    '',
    `Use the card below as the full source of truth for who ${char.name} is — follow its facts, voice, tense, formatting conventions and any writing instructions in it. Match the style of the reference openings (length, narration vs *asterisks*, quote style) but write something new.`,
    '',
    'CHARACTER CARD',
    card.join('\n\n'),
    ...canonBlock,
    '',
    examplesNote,
    examplesText,
    '',
    'RULES',
    `- Length: about ${Math.max(150, Math.round(maxWords * 0.5))}–${maxWords} words in 2–5 paragraphs, like the reference openings.`,
    `- Write only ${char.name}'s opening message and the narration that frames it. Never write ${user}'s words, thoughts, decisions or actions; leave space for ${user} to respond. Never speak as ${user}.`,
    '- Start inside a vivid, specific moment; end on an open beat (a question, a gesture, a complication).',
    '- Spoken dialogue goes in double quotes and should carry real weight (typically about half the message); narration supports it.',
    "- Stay in character and in the card's world. Respect every fact in the card (names, relationships, setting, time, established events).",
    "- If an ESTABLISHED CANON section is present: keep its facts correct and consistent — the new opening is another moment of that same story, not a reboot of it.",
    '- Output ONLY the greeting message text — no preamble, no explanation, no headings, no code fences, no notes about what you did.',
    '',
    "THE PLAYER'S WISH FOR THIS OPENING (follow it closely — setting, mood, events, relationship state, anything specific):",
    idea ? idea : 'No specific wish — invent an opening that fits the card and feels clearly different from the existing openings.',
  ].join('\n');

  return {
    maxWords,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: `Write the greeting message for ${char.name} now. Output only its text.` },
    ],
  };
}

/**
 * Token budget for a greeting request. Writing a greeting is creative work, so a thinking model may
 * reason first (some models refuse to answer well without it) — its thinking tokens count against
 * max_tokens, so the allowance grows with the reasoning effort / thinking budget on top of the room the
 * greeting itself needs. With reasoning off (or Auto on a non-thinking model) it stays at the base.
 */
export function greetingMaxTokens(
  settings: Pick<Settings, 'reasoningEffort' | 'thinkingBudget'>,
  maxWords: number,
): number {
  const base = Math.max(1500, maxWords * 2 + 600);
  return Math.min(16000, Math.max(base, 2400) + reasoningHeadroom(settings));
}

/**
 * One non-streaming request that returns the greeting text (fences/preamble stripped).
 * Reasoning follows your settings (Reasoning effort + Thinking budget) — models that need to think
 * before writing can do so. The request goes to the routing set in Settings → task route "greeting"
 * (Character sheet → Messages → Write a greeting with AI → Connection/Model), falling back to the chat
 * connection when none is chosen.
 */
export async function generateGreeting(settings: Settings, input: GreetingInput): Promise<string> {
  const { messages, maxWords } = buildGreetingPrompt(input);
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.95,
        topP: 0.95,
        maxTokens: greetingMaxTokens(settings, maxWords),
        presencePenalty: 0.2,
        frequencyPenalty: 0.2,
      },
    },
    messages,
    { route: settings.taskRoutes?.greeting ?? null },
  );

  let text = res.content.trim();
  // strip an accidental markdown code fence around the whole answer
  const fence = text.match(/^```[a-z0-9-]*\n([\s\S]*?)\n```$/i);
  if (fence) text = fence[1].trim();
  if (!text) throw new Error('The model returned an empty greeting — try again or pick another model.');
  return text;
}
