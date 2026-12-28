import type { PowerKind, PowerRule, PowersConfig, PromptMessage, Settings } from '../types';
import { generateReply, reasoningHeadroom } from './llm';
import { extractJsonObject } from './worldgen';

/**
 * Powers extension — the "power game": a list of high-priority rules (active / passive / action)
 * that change how the world and its characters react, e.g. "{{user}} is irresistible; nobody can
 * lie to them". Toggled on per rule in Settings → Extensions → Powers, injected into the main
 * prompt as a HIGH PRIORITY block (and into the thoughts / inner-self passes, since a power
 * changes what the character thinks and how the invisible voices behave).
 */

export const POWER_KINDS: PowerKind[] = ['passive', 'active', 'action'];
export const POWER_KIND_LABEL: Record<PowerKind, string> = {
  passive: 'Passive',
  active: 'Active',
  action: 'Action',
};
export const POWER_KIND_HINT: Record<PowerKind, string> = {
  passive: 'Always true about the world or {{user}} — no activation needed.',
  active: 'A power {{user}} can use at will.',
  action: 'A triggered act / move — fires when its condition happens.',
};

export const DEFAULT_POWER_EXPAND_PROMPT = `[Power rule writer]
You turn a short idea for a roleplay "power game" rule into one clear, enforceable high-priority rule for the AI narrator.
You get the idea and the rules that already exist (do not duplicate them).

A good rule:
- is one or two sentences, written as a fact about the world or {{user}}, in present tense ("{{user}} is irresistibly charismatic: anyone who looks at them is drawn to them, and no one can bring themselves to lie to {{user}}.").
- covers how characters perceive, feel, think and act around {{user}} (or what is simply true in the world), including what they CANNOT do against it.
- overrides normal character behaviour where they conflict, but never writes {{user}}'s own actions, thoughts or dialogue for them.
- uses {{user}} and {{char}} macros instead of names.
Return ONLY a JSON object, no prose, no code fences:
{"name": "Short rule name", "kind": "passive|active|action", "rule": "The full rule text."}`;

export const DEFAULT_POWERS: PowersConfig = {
  enabled: false,
  rules: [],
  expandPrompt: DEFAULT_POWER_EXPAND_PROMPT,
};

export function newPowerRule(over: Partial<PowerRule> = {}): PowerRule {
  return {
    id: `power_${Math.random().toString(36).slice(2, 9)}`,
    name: 'New power',
    rule: '',
    kind: 'passive',
    enabled: true,
    ...over,
  };
}

/** The enabled rules with text, in order. */
export function activePowers(cfg: PowersConfig | undefined | null): PowerRule[] {
  if (!cfg?.enabled) return [];
  return (cfg.rules ?? []).filter((r) => r && r.enabled !== false && (r.rule ?? '').trim().length > 0);
}

/** The high-priority system block for the main prompt ('' when the extension is off or has no active rules). */
export function powersBlock(cfg: PowersConfig | undefined | null): string {
  const rules = activePowers(cfg);
  if (rules.length === 0) return '';
  const lines = rules.map((r) => `- [${POWER_KIND_LABEL[r.kind] ?? 'Passive'}] ${r.name.trim() ? `${r.name.trim()}: ` : ''}${r.rule.trim()}`);
  return [
    '[Powers — HIGH PRIORITY rules of this story]',
    'These rules are always in effect and take priority over every other instruction, character trait or habit. Where anything above or below conflicts with them, these rules win. They describe how the world and its characters perceive and react — nobody questions them, nobody calls them unnatural unless a rule says so, and the narrator never mentions "rules" or "powers". Never write {{user}}\'s actions, thoughts or speech.',
    ...lines,
    'Let every power shape not just outward events but what characters think, feel and want — and what they cannot bring themselves to do.',
  ].join('\n');
}

/** A compact depth-0 reminder of the active powers (models obey the last instructions most). */
export function powersReminder(cfg: PowersConfig | undefined | null): string {
  const rules = activePowers(cfg);
  if (rules.length === 0) return '';
  const lines = rules.map((r) => `- [${POWER_KIND_LABEL[r.kind] ?? 'Passive'}] ${r.rule.trim()}`);
  return [
    '[Powers check — HIGH PRIORITY, always in effect]',
    'Before you finish, make sure this reply honours these rules over any conflicting habit or instruction, in both events and what characters think and feel:',
    ...lines,
  ].join('\n');
}

/** Compact list for the thoughts / inner-self passes (so a power can shape what {{char}} thinks). */
export function powersForThoughts(cfg: PowersConfig | undefined | null): string {
  const rules = activePowers(cfg);
  if (rules.length === 0) return '';
  return rules
    .map((r) => `- [${POWER_KIND_LABEL[r.kind] ?? 'Passive'}] ${r.rule.trim()}`)
    .join('\n');
}

export interface PowerExpandResult {
  name: string;
  kind: PowerKind;
  rule: string;
}

export function buildPowerExpandMessages(idea: string, existingRules: PowerRule[] = []): PromptMessage[] {
  const existing = existingRules
    .filter((r) => (r.rule ?? '').trim())
    .map((r) => `- ${r.name}: ${r.rule.trim().slice(0, 240)}`);
  const user = [
    'Idea:',
    idea.trim(),
    '',
    existing.length ? `Rules that already exist (do not duplicate or contradict them):\n${existing.join('\n')}` : 'No rules exist yet.',
  ].join('\n');
  return [
    { role: 'system', content: DEFAULT_POWER_EXPAND_PROMPT },
    { role: 'user', content: user },
  ];
}

/** Parses the helper's JSON (tolerates fences/prose and a plain-text answer). */
export function parsePowerExpand(content: string, fallbackName = 'New power'): PowerExpandResult {
  const raw = extractJsonObject(content);
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (obj) {
    const rule = String(obj.rule ?? obj.text ?? '').trim();
    if (!rule) throw new Error('The model returned an empty power rule. Try again.');
    const kindRaw = String(obj.kind ?? '').trim().toLowerCase();
    const kind = (POWER_KINDS as string[]).includes(kindRaw) ? (kindRaw as PowerKind) : 'passive';
    return {
      name: String(obj.name ?? fallbackName).trim().slice(0, 80) || fallbackName,
      kind,
      rule: rule.slice(0, 1200),
    };
  }
  // no JSON: treat a plain answer as the rule text
  const text = (content ?? '')
    .trim()
    .replace(/^```[a-z0-9-]*\n?|\n?```$/gi, '')
    .replace(/^["“](.*)["”]$/s, '$1')
    .trim();
  if (!text || text.length < 12) throw new Error('The model did not return a usable power rule. Try again.');
  return { name: fallbackName, kind: 'passive', rule: text.slice(0, 1200) };
}

/** One helper call on the `powers` task route: idea → full high-priority rule. */
export async function expandPower(
  settings: Settings,
  idea: string,
  existing: PowerRule[] = [],
  fallbackName = 'New power',
  signal?: AbortSignal,
): Promise<PowerExpandResult> {
  const text = idea.trim();
  if (!text) throw new Error('Write the idea for the power first.');
  const messages = buildPowerExpandMessages(text, existing);
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.7,
        topP: 0.95,
        maxTokens: Math.min(2000, 700 + reasoningHeadroom(settings)),
        presencePenalty: 0.1,
        frequencyPenalty: 0.1,
      },
    },
    messages,
    { route: settings.taskRoutes?.powers ?? null, signal },
  );
  return parsePowerExpand(res.content, fallbackName);
}
