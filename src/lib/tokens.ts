import type { PromptMessage } from '../types';

/** Cheap, provider-agnostic token estimate (~3.8 chars/token for English prose). */
export function estimateTokens(text: string | undefined | null): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.8) + 2;
}

export function estimateMessagesTokens(messages: PromptMessage[]): number {
  let total = 0;
  for (const m of messages) total += estimateTokens(m.content) + 4;
  return total;
}

export function estimateHistoryTokens(messages: { role: string; content: string }[]): number {
  let total = 0;
  for (const m of messages) total += estimateTokens(m.content) + 4;
  return total;
}
