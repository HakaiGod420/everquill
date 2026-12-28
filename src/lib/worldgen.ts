import type { LoreEntry, PromptMessage, Settings, World } from '../types';
import { generateReply, reasoningHeadroom } from './llm';

/**
 * AI world builder (Settings → Worlds → Generate with AI).
 * Takes a free-form instruction (or pasted lore text) and asks the model to produce a worldbook:
 * always-on entries for the world's rules/cosmology and keyword entries for places, people and things.
 */

export interface WorldGenDraft {
  name: string;
  description: string;
  entries: { name: string; keys: string[]; constant: boolean; content: string }[];
}

export const WORLD_GEN_SYSTEM = `You build a worldbook (world setting) for a private roleplay. The user gives you an instruction or pasted lore text. Turn it into a compact, usable worldbook.

Return ONLY a JSON object, no prose and no code fences, in exactly this shape:
{"name": "Short world name", "description": "One sentence describing the world", "entries": [{"name": "Entry title", "keys": ["keyword", "alias"], "constant": false, "content": "The fact / rule text."}]}

RULES
- Split the material into entries at natural boundaries: one fact, place, faction, character, rule or concept per entry.
- "constant": true for world rules that must ALWAYS be active (cosmology, tone, genre rules, magic/tech laws, major factions that colour every scene, hard setting facts). "constant": false for places, people, items and topics that should only appear when mentioned — give those 2–5 short lowercase keywords ("keys") that would appear in chat when the topic comes up.
- Keep the user's wording and facts wherever possible. Do not invent contradicting facts; only fill in small sensible details the text leaves open.
- Content: plain factual prose, 1–4 sentences per entry, present tense. No headings, no markdown, no lists inside content.
- Write 4–14 entries depending on how much material there is. Keep the total under about 1200 words.`;

export function buildWorldGenMessages(input: string, existingName?: string): PromptMessage[] {
  const text = input.trim();
  const user = [
    existingName ? `World name to expand or rebuild: ${existingName}` : '',
    'Build a worldbook from this:',
    '',
    text,
  ]
    .filter((l) => l !== '')
    .join('\n');
  return [
    { role: 'system', content: WORLD_GEN_SYSTEM },
    { role: 'user', content: user },
  ];
}

/** Pulls the first balanced JSON object/array out of a model reply (tolerates prose and code fences). */
export function extractJsonObject(text: string): unknown {
  let t = (text ?? '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(t.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

const cleanKeys = (raw: unknown): string[] => {
  if (Array.isArray(raw)) {
    return raw
      .map((k) => String(k ?? '').trim().toLowerCase())
      .filter((k) => k.length > 0)
      .slice(0, 8);
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length > 0)
      .slice(0, 8);
  }
  return [];
};

/** Parses the model's world JSON into a draft; throws a friendly error when nothing usable came back. */
export function parseWorldGen(content: string, fallbackName = 'Generated world'): WorldGenDraft {
  const raw = extractJsonObject(content);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('The model did not return a worldbook. Try again, or rephrase the instruction.');
  }
  const obj = raw as Record<string, unknown>;
  const rawEntries = Array.isArray(obj.entries) ? obj.entries : Array.isArray(raw) ? raw : [];
  const entries: WorldGenDraft['entries'] = [];
  for (const item of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    const content = String(e.content ?? e.text ?? '').trim();
    if (!content) continue;
    const keys = cleanKeys(e.keys ?? e.keywords ?? e.key);
    const constant = e.constant === true || e.always === true || keys.length === 0;
    entries.push({
      name: String(e.name ?? e.title ?? keys[0] ?? `Entry ${entries.length + 1}`).trim().slice(0, 80),
      keys: constant ? [] : keys,
      constant,
      content: content.slice(0, 4000),
    });
    if (entries.length >= 40) break;
  }
  if (entries.length === 0) throw new Error('The model returned no world entries. Try again with a bit more detail.');
  return {
    name: String(obj.name ?? fallbackName).trim().slice(0, 80) || fallbackName,
    description: String(obj.description ?? '').trim().slice(0, 300),
    entries,
  };
}

export const newWorldEntryId = () => `went_${Math.random().toString(36).slice(2, 9)}`;

/** Turns a draft into a full World (entries get fresh ids and ordered insertion indices). */
export function worldFromDraft(draft: WorldGenDraft, now = Date.now()): World {
  const entries: LoreEntry[] = draft.entries.map((e, i) => ({
    id: newWorldEntryId(),
    name: e.name,
    keys: e.keys,
    secondaryKeys: [],
    content: e.content,
    enabled: true,
    constant: e.constant,
    selective: false,
    caseSensitive: false,
    insertionOrder: (i + 1) * 100,
    position: 'before',
    depth: 4,
    role: 'system',
  }));
  return {
    id: `world_${Math.random().toString(36).slice(2, 9)}`,
    name: draft.name,
    description: draft.description,
    entries,
    scanDepth: 4,
    tokenBudget: 1500,
    recursive: false,
    createdAt: now,
    updatedAt: now,
  };
}

/** One model call → world draft. Uses the active chat connection (same as chat) with a generous token budget. */
export async function generateWorld(settings: Settings, instruction: string, existingName?: string): Promise<World> {
  const input = instruction.trim();
  if (!input) throw new Error('Write an instruction or paste some world text first.');
  const messages = buildWorldGenMessages(input, existingName);
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.85,
        topP: 0.95,
        maxTokens: Math.min(12000, 3200 + reasoningHeadroom(settings)),
        presencePenalty: 0.1,
        frequencyPenalty: 0.1,
      },
    },
    messages,
    { route: settings.taskRoutes?.world ?? null },
  );
  const draft = parseWorldGen(res.content, existingName || 'Generated world');
  return worldFromDraft(draft);
}
