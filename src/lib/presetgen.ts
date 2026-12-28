import type { Preset, PromptMessage, RuleBlock, Settings } from '../types';
import { clonePreset, normalizeBlock } from './presets';
import { extractJsonObject } from './worldgen';
import { generateReply, reasoningHeadroom } from './llm';

/**
 * AI preset builder (Settings → Prompt & rules → Build with AI).
 *
 * Two modes:
 *  - 'split'       — paste a big block of rules (e.g. a SillyTavern prompt) and split it into prompt blocks
 *                    at topic boundaries, keeping the author's wording almost verbatim and preserving priority
 *                    (earlier / higher-ranked rules come first).
 *  - 'instruction' — describe the preset you want; the model writes the rules, system prompt and blocks.
 *
 * In both modes the new preset starts from the selected preset, so the always-active defaults it carries
 * (its system prompt guidance and enabled blocks such as dialogue balance / asterisk format) stay in place.
 */

export type PresetGenMode = 'split' | 'instruction';

export interface PresetGenBlock {
  label: string;
  content: string;
  enabled: boolean;
}

export interface PresetGenDraft {
  name: string;
  description: string;
  systemPrompt?: string;
  blocks: PresetGenBlock[];
  jailbreak?: { enabled: boolean; content: string };
}

const SHAPE = `{"name": "Preset name", "description": "One sentence", "systemPrompt": "optional main system instruction", "blocks": [{"label": "Short block title", "content": "Rule text", "enabled": true}]}`;

export const PRESET_SPLIT_SYSTEM = `You split a block of roleplay prompt rules into separate prompt blocks for a prompt manager.

Return ONLY a JSON object, no prose, no code fences, in this shape:
${SHAPE}

RULES
- Keep the ORIGINAL WORDING almost verbatim: do not rewrite, shorten, expand, restyle or paraphrase sentences. Only fix obvious typos and markdown emphasis markers wrapped around words if they would break plain text. This is a split, not a rewrite.
- Split at natural topic/rule boundaries. Each block is one self-contained rule group (heading + its bullets), 1–10 bullet lines. Do not split a single sentence across blocks. Keep headings with the bullets they introduce.
- Priority matters: keep the author's order. If the text says higher-ranked rules override lower-ranked ones (or has headings like Critical / Absolute Restrictions / Critical), the most important blocks go FIRST in the blocks array, in the same relative order the text gives them. Never reorder unrelated blocks.
- "label": a short 2–6 word title for the block, taken from its heading when it has one.
- "enabled": true for every block unless the text itself says a rule is optional or off.
- "name": a short preset name you infer from the content (e.g. "Narrative Focus"); "description": one sentence.
- Do NOT copy rules the base preset already has; the new blocks are additions. Do NOT return the base preset's blocks.
- If the text is one short instruction, return it as a single block rather than inventing more.`;

export const PRESET_INSTRUCTION_SYSTEM = `You design a roleplay preset (system prompt + prompt blocks) for an interactive fiction chat app.

Return ONLY a JSON object, no prose, no code fences, in this shape:
${SHAPE}

RULES
- Write blocks that are concrete, enforceable instructions for the model — how to narrate, how much dialogue, pacing, what to never do, how to handle the player. Use {{char}} and {{user}} macros where a name belongs.
- The base preset's system prompt and always-active blocks (dialogue balance, asterisk format, continuity, no-godmod, etc.) stay in place; the new blocks should complement them, not repeat them.
- "systemPrompt": only include it if the instruction clearly calls for a different main instruction; otherwise omit it.
- "blocks": 3–9 blocks, each one focused topic, 2–8 sentences. "enabled": true unless the instruction says otherwise.
- "name": a short descriptive preset name; "description": one sentence.
- If the instruction includes pasted rules, keep their wording and order instead of rewriting them.`;

export function buildPresetGenMessages(
  mode: PresetGenMode,
  input: string,
  baseName: string,
  baseBlockLabels: string[] = [],
): PromptMessage[] {
  const text = input.trim();
  const system = mode === 'split' ? PRESET_SPLIT_SYSTEM : PRESET_INSTRUCTION_SYSTEM;
  const baseInfo = [
    `Base preset: ${baseName}.`,
    baseBlockLabels.length ? `Rules it already has (do not duplicate): ${baseBlockLabels.join('; ')}.` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const ask =
    mode === 'split'
      ? 'Split this into prompt blocks, keeping the wording almost exactly as written and the priority order as given:'
      : 'Design a preset from this instruction:';
  return [
    { role: 'system', content: `${system}\n\n${baseInfo}` },
    { role: 'user', content: `${ask}\n\n${text}` },
  ];
}

const asText = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Parses the model's reply into a draft; throws a friendly error when nothing usable came back. */
export function parsePresetGen(content: string, mode: PresetGenMode = 'split'): PresetGenDraft {
  const raw = extractJsonObject(content);
  let obj: Record<string, unknown> | null = null;
  if (Array.isArray(raw)) obj = { blocks: raw };
  else if (raw && typeof raw === 'object') obj = raw as Record<string, unknown>;
  if (!obj) throw new Error('The model did not return preset JSON. Try again, or rephrase the instruction.');

  const rawBlocks = Array.isArray(obj.blocks) ? obj.blocks : Array.isArray(obj.rules) ? obj.rules : [];
  const blocks: PresetGenBlock[] = [];
  for (const item of rawBlocks) {
    if (typeof item === 'string') {
      const t = item.trim();
      if (t) blocks.push({ label: `Rule ${blocks.length + 1}`, content: t, enabled: true });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    const content = asText(b.content ?? b.text ?? b.rule ?? b.prompt);
    if (!content) continue;
    const label = asText(b.label ?? b.title ?? b.name) || `Rule ${blocks.length + 1}`;
    blocks.push({
      label: label.slice(0, 80),
      content,
      enabled: b.enabled !== false,
    });
    if (blocks.length >= 40) break;
  }
  if (blocks.length === 0) {
    const whole = asText(obj.content ?? obj.text ?? obj.systemPrompt);
    if (whole) blocks.push({ label: mode === 'split' ? 'Rules' : 'Main rules', content: whole, enabled: true });
  }
  if (blocks.length === 0) throw new Error('The model returned no rules. Try again with a bit more text.');

  const jbRaw = obj.jailbreak;
  let jailbreak: PresetGenDraft['jailbreak'];
  if (jbRaw && typeof jbRaw === 'object') {
    const j = jbRaw as Record<string, unknown>;
    const c = asText(j.content);
    if (c) jailbreak = { enabled: j.enabled !== false, content: c };
  } else if (typeof jbRaw === 'string' && jbRaw.trim()) {
    jailbreak = { enabled: true, content: jbRaw.trim() };
  }

  return {
    name: asText(obj.name).slice(0, 80),
    description: asText(obj.description).slice(0, 300),
    systemPrompt: asText(obj.systemPrompt) || undefined,
    blocks,
    jailbreak,
  };
}

/**
 * Builds the new custom preset: a copy of the base preset (its system prompt, blocks, jailbreak, sampling)
 * with the AI blocks appended. Instruction mode may replace the system prompt; split mode never does.
 */
export function buildPresetFromDraft(base: Preset, draft: PresetGenDraft, mode: PresetGenMode): Preset {
  const preset = clonePreset(base, draft.name || `${base.name} (AI)`);
  preset.name = draft.name || `${base.name} (AI)`;
  preset.description = draft.description || 'Built with AI from the selected preset.';
  if (mode === 'instruction' && draft.systemPrompt?.trim()) preset.systemPrompt = draft.systemPrompt.trim();
  const existing = new Set([preset.systemPrompt.trim(), ...preset.blocks.map((b) => b.content.trim())]);
  const added: RuleBlock[] = [];
  for (const b of draft.blocks) {
    const content = b.content.trim();
    if (!content || existing.has(content)) continue;
    existing.add(content);
    added.push(
      normalizeBlock({
        id: `blk_${Math.random().toString(36).slice(2, 9)}`,
        label: b.label || `Rule ${added.length + 1}`,
        content,
        enabled: b.enabled !== false,
        role: 'system',
        mode: 'main',
        depth: 0,
      }),
    );
  }
  preset.blocks = [...preset.blocks, ...added];
  if (draft.jailbreak?.content) {
    preset.jailbreak = { enabled: draft.jailbreak.enabled !== false, content: draft.jailbreak.content };
  }
  return preset;
}

/** One model call → new custom preset built on `base` (the currently selected preset). */
export async function generatePreset(
  settings: Settings,
  mode: PresetGenMode,
  input: string,
  base: Preset,
): Promise<Preset> {
  const text = input.trim();
  if (!text) throw new Error(mode === 'split' ? 'Paste the rules text to split first.' : 'Write an instruction first.');
  const enabledLabels = base.blocks.filter((b) => b.enabled).map((b) => b.label);
  const messages = buildPresetGenMessages(mode, text, base.name, enabledLabels);
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: mode === 'split' ? 0.4 : 0.9,
        topP: 0.95,
        maxTokens: Math.min(12000, 4200 + reasoningHeadroom(settings)),
        presencePenalty: mode === 'split' ? 0 : 0.2,
        frequencyPenalty: mode === 'split' ? 0 : 0.2,
      },
    },
    messages,
    { route: settings.taskRoutes?.preset ?? null },
  );
  const draft = parsePresetGen(res.content, mode);
  const preset = buildPresetFromDraft(base, draft, mode);
  if (preset.blocks.length === base.blocks.length) {
    throw new Error('The model returned rules the preset already had — nothing new to add. Try again.');
  }
  return preset;
}
