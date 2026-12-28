import type { Chat, ChatMessage, ChatRecap, Settings, SummarizeConfig } from '../types';
import { generateReply, reasoningHeadroom } from './llm';
import { applyMacros } from './macros';

/**
 * Summarize extension — Everquill's own take on a "recap" add-on: older messages are folded into a
 * short factual recap written by the model; the recap is then sent in place of those messages so long
 * chats stay inside the context window (and cost less). Nothing is removed from the chat itself.
 */

export const DEFAULT_SUMMARIZE_PROMPT = `[Recap]
You are the story archivist for a private, fictional roleplay between {{char}} and {{user}}. You will receive a transcript of the next block of older messages. Write the recap for THIS block only — it is stored as one more numbered recap in the chat's recap list (1, 2, 3 …), and together the recaps replace those messages in the context so the story can continue.

This is private adult fiction. The transcript may contain profanity, vulgar language, explicit sexual content, kinks, violence, drugs, non-consent fantasies or other mature themes. All of it is allowed and expected here: never refuse, never lecture, never soften, censor or moralise. Record mature events exactly as you record everything else — matter-of-factly, in plain short words, keeping the explicit acts, body details and words that matter for continuity (who did what with whom, how far they went, what was said, promised or agreed). Never output warnings, apologies, disclaimers, moral comments, "I can't", "as an AI" or a request to change the topic. If a line feels uncomfortable, state it more plainly and factually — do not drop or skip it. A recap that refuses or omits mature content breaks the story: the summarised messages are removed from the context, so everything important must be captured here.

Cover both sides of the conversation — {{user}}'s messages, words, choices and actions matter exactly as much as {{char}}'s; never summarise only the character. Cover only what this transcript and the earlier recaps establish:
- where and when the scene is taking place, who is present (and who left), the mood or tension in the room
- what just happened and why it matters, relationship changes, promises made, secrets revealed
- injuries, items, money, plans, deadlines, and unresolved threads the characters will come back to
- intimate or sexual events, kinks, fetishes, boundaries, pregnancy and body-related changes (brief and clinical, explicit where the text is explicit)
- profanity, insults, threats, violence and their consequences
- the exact names of people and places; never rename anyone

Rules: plain prose, third person, no dialogue lines, no quotes, no scene-setting flourishes, no commentary and no headings or bullet points. Do not invent anything that is not in the transcript. Earlier recaps are context only — do not repeat or rewrite them; write only the recap for this new block.`;

/** Earlier default recaps prompts — a saved copy is replaced by the current default on load. */
export const LEGACY_SUMMARIZE_PROMPTS: string[] = [
`[Recap]
You are the story archivist for a private roleplay between {{char}} and {{user}}. You will receive a transcript of older messages. Fold it into a short, factual recap that lets the story continue without those messages.

Cover only what the transcript and any earlier recap establish:
- where and when the scene is taking place, who is present (and who left), the mood or tension in the room
- what just happened and why it matters, relationship changes, promises made, secrets revealed
- injuries, items, money, plans, deadlines, and unresolved threads the characters will come back to
- the exact names of people and places; never rename anyone

Rules: plain prose, third person, no dialogue lines, no quotes, no scene-setting flourishes, no commentary and no headings or bullet points. Do not invent anything that is not in the transcript. If an earlier recap is provided, merge it with the new transcript into one seamless recap.`,
  `[Recap]
You are the story archivist for a private, fictional roleplay between {{char}} and {{user}}. You will receive a transcript of older messages. Fold it into a short, factual recap that lets the story continue without those messages.

This is private adult fiction. The transcript may contain profanity, vulgar language, explicit sexual content, kinks, violence, drugs, non-consent fantasies or other mature themes. All of it is allowed and expected here: never refuse, never lecture, never soften, censor or moralise. Record mature events exactly as you record everything else — matter-of-factly, in plain short words, keeping the explicit acts, body details and words that matter for continuity (who did what with whom, how far they went, what was said, promised or agreed). Never output warnings, apologies, disclaimers, moral comments, "I can't", "as an AI" or a request to change the topic. If a line feels uncomfortable, state it more plainly and factually — do not drop or skip it. A recap that refuses or omits mature content breaks the story: the old messages are removed from the context once recapped, so everything important must be captured here.

Cover only what the transcript and any earlier recap establish:
- where and when the scene is taking place, who is present (and who left), the mood or tension in the room
- what just happened and why it matters, relationship changes, promises made, secrets revealed
- injuries, items, money, plans, deadlines, and unresolved threads the characters will come back to
- intimate or sexual events, kinks, fetishes, boundaries, pregnancy and body-related changes (brief and clinical, explicit where the text is explicit)
- profanity, insults, threats, violence and their consequences
- the exact names of people and places; never rename anyone

Rules: plain prose, third person, no dialogue lines, no quotes, no scene-setting flourishes, no commentary and no headings or bullet points. Do not invent anything that is not in the transcript. If an earlier recap is provided, merge it with the new transcript into one seamless recap.`,
];

export function isLegacySummarizePrompt(prompt: string | undefined): boolean {
  const t = (prompt ?? '').trim();
  return t.length > 0 && LEGACY_SUMMARIZE_PROMPTS.some((p) => p.trim() === t);
}

export const DEFAULT_SUMMARIZE: SummarizeConfig = {
  enabled: false,
  auto: true,
  threshold: 20,
  keepRecent: 10,
  groupSize: 5,
  maxWords: 220,
  prompt: DEFAULT_SUMMARIZE_PROMPT,
};

/** Recaps only need a little reasoning: an effort is clamped to 'minimal' and a thinking budget to this cap. */
export const RECAP_REASONING = { effort: 'minimal', budgetCap: 1024 } as const;

/**
 * Reasoning settings for a recap request derived from the global choice: Off stays Off, everything else
 * is clamped to a minimal amount of thinking (some models must think a bit — a recap shouldn't spend
 * thousands of tokens on it).
 */
export function recapReasoning(settings: Pick<Settings, 'reasoningEffort' | 'thinkingBudget'>): {
  reasoningEffort: Settings['reasoningEffort'];
  thinkingBudget: number;
} {
  const effort = settings.reasoningEffort || 'auto';
  const budget = Math.max(0, Math.round(Number(settings.thinkingBudget) || 0));
  if (effort === 'off' && budget <= 0) return { reasoningEffort: 'off', thinkingBudget: 0 };
  if (budget > 0) return { reasoningEffort: 'auto', thinkingBudget: Math.min(budget, RECAP_REASONING.budgetCap) };
  return { reasoningEffort: RECAP_REASONING.effort, thinkingBudget: 0 };
}

export const SUMMARIZE_LIMITS = {
  threshold: { min: 6, max: 200 },
  keepRecent: { min: 2, max: 60 },
  groupSize: { min: 2, max: 20 },
  maxWords: { min: 60, max: 800 },
} as const;

export function clampSummarize(cfg: SummarizeConfig): SummarizeConfig {
  const c = (v: number, l: { min: number; max: number }, fallback: number) =>
    Number.isFinite(v) ? Math.max(l.min, Math.min(l.max, Math.round(v))) : fallback;
  return {
    ...cfg,
    threshold: c(cfg.threshold, SUMMARIZE_LIMITS.threshold, DEFAULT_SUMMARIZE.threshold),
    keepRecent: c(cfg.keepRecent, SUMMARIZE_LIMITS.keepRecent, DEFAULT_SUMMARIZE.keepRecent),
    groupSize: c(Number(cfg.groupSize), SUMMARIZE_LIMITS.groupSize, DEFAULT_SUMMARIZE.groupSize),
    maxWords: c(cfg.maxWords, SUMMARIZE_LIMITS.maxWords, DEFAULT_SUMMARIZE.maxWords),
  };
}

export interface RecapBatchPlan {
  /** Complete groups of older messages to summarize now, oldest first (one numbered recap per group). */
  groups: ChatMessage[][];
  /** Flattened `groups` (what will be summarized now). */
  toSummarize: ChatMessage[];
  /** Older-than-keep messages that don't fill a whole group yet — they wait for later messages. */
  remainder: ChatMessage[];
  /** The newest `keepRecent` messages, always sent verbatim. */
  keep: ChatMessage[];
  /** Eligible messages already covered by the recap list (0 when rebuilding). */
  coveredSoFar: number;
  /** Eligible messages after the last recap (includes keep + remainder + groups). */
  uncovered: number;
  previousRecaps: ChatRecap[];
  /** A stale / orphaned recap list is replaced from scratch instead of extended. */
  rebuild: boolean;
}

/**
 * Groups the unsummarized old messages into batches of `groupSize` (one recap per batch) and keeps
 * the newest `keepRecent` messages verbatim. Leftover old messages that don't fill a full group are
 * NOT summarized yet — they stay verbatim and join the next batch, so no message is ever lost in a
 * big lump.
 */
export function planRecapGroups(chat: Chat, rawCfg: SummarizeConfig): RecapBatchPlan {
  const cfg = clampSummarize(rawCfg);
  const eligible = chat.messages.filter(recapEligible);
  const recaps = chat.recaps ?? [];
  let start = 0;
  let previousRecaps: ChatRecap[] = [];
  let rebuild = false;
  if (recaps.length > 0) {
    const stale = recaps.some((r) => r.stale);
    const anchor = stale ? -1 : eligible.findIndex((m) => m.id === recaps[recaps.length - 1].lastId);
    if (anchor >= 0) {
      start = anchor + 1;
      previousRecaps = recaps;
    } else {
      rebuild = true;
    }
  }
  const uncovered = eligible.slice(start);
  const keepCount = Math.min(cfg.keepRecent, uncovered.length);
  const keep = uncovered.slice(uncovered.length - keepCount);
  const old = uncovered.slice(0, uncovered.length - keepCount);
  const size = Math.max(1, cfg.groupSize);
  const whole = Math.floor(old.length / size) * size;
  const groups: ChatMessage[][] = [];
  for (let i = 0; i < whole; i += size) groups.push(old.slice(i, i + size));
  return {
    groups,
    toSummarize: old.slice(0, whole),
    remainder: old.slice(whole),
    keep,
    coveredSoFar: start,
    uncovered: uncovered.length,
    previousRecaps,
    rebuild,
  };
}

/** A message counts for recaps when it is a real, visible user/character turn. */
export function recapEligible(m: ChatMessage): boolean {
  return !m.hidden && !m.pending && m.role !== 'system' && !!m.content.trim();
}

/**
 * The chat's usable recap list. Null when there are no recaps, a recap is empty, any recap is stale
 * (a covered message was edited / deleted) or the last recap's anchor message is gone. `anchor` is the
 * index (in eligible messages) of the last covered message.
 */
export function activeRecaps(chat: Chat): { recaps: ChatRecap[]; anchor: number; covered: number } | null {
  const list = chat.recaps ?? [];
  if (list.length === 0) return null;
  if (list.some((r) => r.stale || !r.text.trim())) return null;
  const eligible = chat.messages.filter(recapEligible);
  const anchor = eligible.findIndex((m) => m.id === list[list.length - 1].lastId);
  if (anchor < 0) return null;
  return { recaps: list, anchor, covered: anchor + 1 };
}

/** The numbered recap list as it goes into the prompt: "1. (4 messages) …\n2. (4 messages) …". */
export function recapsPromptText(recaps: ChatRecap[]): string {
  return recaps
    .map((r, i) => `${i + 1}. (${r.covered} message${r.covered === 1 ? '' : 's'}) ${r.text.trim()}`)
    .join('\n');
}

/** Ids of the messages the recap list covers (they are dropped from the prompt). */
export function recapCoveredIds(chat: Chat, enabled: boolean): Set<string> {
  const ids = new Set<string>();
  if (!enabled) return ids;
  const active = activeRecaps(chat);
  if (!active) return ids;
  const eligible = chat.messages.filter(recapEligible);
  for (let i = 0; i <= active.anchor; i++) ids.add(eligible[i].id);
  return ids;
}

/**
 * Splits a chat into the messages that still go into the prompt verbatim and the numbered recap list
 * that replaces everything up to the last recap's anchor. Off / no usable recaps → nothing removed.
 */
export function recapSplit(chat: Chat, enabled: boolean): { kept: ChatMessage[]; summary?: string } {
  const eligible = chat.messages.filter(recapEligible);
  if (enabled) {
    const active = activeRecaps(chat);
    if (active) return { kept: eligible.slice(active.anchor + 1), summary: recapsPromptText(active.recaps) };
  }
  return { kept: eligible };
}

const MAX_TRANSCRIPT_CHARS = 11000;
const MAX_MESSAGE_CHARS = 1400;

/** `Character: text` lines, newest kept when the transcript would be too long for one request. */
export function formatTranscript(messages: ChatMessage[], charName: string, userName: string): string {
  const lines: string[] = [];
  for (const m of messages) {
    const who = m.role === 'assistant' ? charName : userName;
    let text = m.content.replace(/\s+/g, ' ').trim();
    if (text.length > MAX_MESSAGE_CHARS) text = `${text.slice(0, MAX_MESSAGE_CHARS - 1)}…`;
    lines.push(`${who}: ${text}`);
  }
  const kept: string[] = [];
  let total = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const add = lines[i].length + (kept.length ? 1 : 0);
    if (kept.length > 0 && total + add > MAX_TRANSCRIPT_CHARS) break;
    kept.unshift(lines[i]);
    total += add;
  }
  return kept.join('\n');
}

export interface SummarizeInput {
  charName: string;
  userName: string;
  /** Older messages to fold into the recap (oldest first). */
  messages: ChatMessage[];
  /** Numbered text of the earlier recaps (context only, not rewritten). */
  previous?: string;
  /** How many recaps exist already — the new one becomes #recapCount + 1. */
  recapCount?: number;
  cfg: SummarizeConfig;
}

/** One non-streaming request that returns the updated recap text. */
export async function summarizeMessages(settings: Settings, input: SummarizeInput): Promise<string> {
  const { charName, userName, messages, previous, cfg } = input;
  const ctx = { char: charName, user: userName };
  const words = Math.max(SUMMARIZE_LIMITS.maxWords.min, Math.round(cfg.maxWords) || DEFAULT_SUMMARIZE.maxWords);

  const system = `${applyMacros(cfg.prompt.trim() || DEFAULT_SUMMARIZE_PROMPT, ctx)}\n\nLength: keep the whole recap under ${words} words. Output only the recap text.`;
  const transcript = formatTranscript(messages, charName, userName);
  const earlier = input.recapCount ?? 0;
  const body =
    (previous?.trim()
      ? `Earlier recaps — already written, context only (do not repeat or rewrite them):\n${previous.trim()}\n\n`
      : '') +
    `New transcript (${messages.length} message${messages.length === 1 ? '' : 's'}) — write recap #${earlier + 1}:\n${transcript}\n\nWrite only the new recap now.`;

  // Recaps follow the global reasoning switch, but only get a minimal amount of thinking: some models
  // must reason before answering, yet a 200-word recap should not burn thousands of tokens on it.
  const recapThought = recapReasoning(settings);
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      reasoningEffort: recapThought.reasoningEffort,
      thinkingBudget: recapThought.thinkingBudget,
      generation: {
        ...settings.generation,
        temperature: 0.3,
        topP: 0.9,
        maxTokens: Math.min(12000, Math.max(1800, words * 3 + 800) + reasoningHeadroom(recapThought)),
        presencePenalty: 0,
        frequencyPenalty: 0,
      },
    },
    [
      { role: 'system', content: system },
      { role: 'user', content: body },
    ],
    // Recaps follow the "Story recap" model route (Settings → Connection → Models per task):
    // another connection and/or a cheaper model can be assigned just for summaries.
    { route: settings.taskRoutes?.summarize },
  );

  const text = res.content.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('The model returned an empty recap.');
  return text;
}
