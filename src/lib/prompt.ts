import type { Character, InjectRole, Preset, PromptMessage, PromptStats, Settings } from '../types';
import { applyMacros } from './macros';
import { normalizeBlock } from './presets';
import { powersBlock, powersReminder } from './powers';
import { estimateTokens } from './tokens';
import { clamp } from './util';
import { loreCorpus, scanLorebook } from './worldinfo';

export interface HistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface BuildPromptInput {
  char: Character;
  /** Visible chat history, oldest first. Excludes the pending placeholder and hidden messages. */
  history: HistoryTurn[];
  settings: Settings;
  preset: Preset;
  /** Extra system-level instruction appended to the main prompt (impersonate helper, etc.). */
  extraSystem?: string;
  /** Extra instruction injected at depth 0, right after the last chat message (continue helper, etc.). */
  tailSystem?: string;
  /** Include the voice-balance rules (default true). Impersonate turns this off — it writes {{user}}'s line. */
  voice?: boolean;
  /**
   * Story recap from the Summarize extension. It replaces the history turns that were already folded
   * into it (the caller passes only the newer turns) and is injected right before the oldest kept one.
   */
  summary?: { text: string; role?: InjectRole };
  /**
   * Live state blocks from the extension system (RPG stats, Chat tracker). Injected at depth 0 as
   * system messages just before the [Voice check] / tail instruction, so they are the freshest context.
   */
  state?: { rpg?: string; tracker?: string; scheme?: string };
}

export interface BuiltPrompt {
  messages: PromptMessage[];
  stats: PromptStats;
  system: string;
}

interface Injection {
  content: string;
  role: InjectRole;
  depth: number;
  order: number;
}

/**
 * Assembles an OpenAI-style messages array from a character card, the active preset, persona,
 * world info and chat history. Order follows SillyTavern conventions:
 *
 *   [system: preset prompt + card system prompt + lore(before) + card definition + persona
 *            + lore(after) + example dialogue + enabled rule blocks + extra]
 *   [chat history, with depth injections spliced in: jailbreak / post-history (depth 0),
 *    card depth prompt, lore(depth), author's note]
 */
export function buildPrompt(input: BuildPromptInput): BuiltPrompt {
  const { char, history, settings, preset } = input;
  const userName = settings.userName.trim() || 'Traveler';
  const ctx = { char: char.name, user: userName };
  const sub = (s: string | undefined) => applyMacros(s ?? '', ctx);

  /* ---------- world info ---------- */
  // Active worlds (Settings → Worlds) are standalone worldbooks: constant entries always go in, keyword entries
  // fire when a key appears in recent chat. They are scanned together with the character's own lorebook.
  const activeWorlds = (settings.worlds ?? []).filter(
    (w) => (settings.activeWorldIds ?? []).includes(w.id) && Array.isArray(w.entries) && w.entries.length > 0,
  );
  // World rules (enabled + always-on entries) are injected as a dedicated "[World setting]" block below, so they
  // reach the prompt no matter the token budget or preset.lorebook. Only keyword entries go through the scan.
  const worldRules = activeWorlds.flatMap((w) =>
    w.entries.filter((e) => e.enabled && e.constant && e.content.trim().length > 0).map((e) => ({ ...e, world: w.name })),
  );
  const worldEntries = activeWorlds.flatMap((w) => w.entries.filter((e) => !e.constant).map((e) => ({ ...e })));
  const loreEntries = [...worldEntries, ...(preset.lorebook ? char.lorebook.entries : [])];
  const loreScanDepth = Math.max(
    char.lorebook.scanDepth || 4,
    ...activeWorlds.map((w) => (Number.isFinite(w.scanDepth) && w.scanDepth > 0 ? w.scanDepth : 4)),
  );
  const scan = scanLorebook(loreEntries, loreCorpus(history, loreScanDepth), {
    recursive: char.lorebook.recursive || activeWorlds.some((w) => w.recursive),
    tokenBudget: Math.max(
      char.lorebook.tokenBudget || 0,
      ...activeWorlds.map((w) => (Number.isFinite(w.tokenBudget) ? w.tokenBudget : 0)),
    ),
  });

  /* ---------- system prompt ---------- */
  const parts: string[] = [];
  const push = (s: string | undefined) => {
    const t = (s ?? '').trim();
    if (t) parts.push(t);
  };

  push(sub(preset.systemPrompt));
  if (char.systemPrompt.trim()) push(sub(char.systemPrompt));

  // Powers extension: high-priority rules of this story's "power game" — they override conflicting habits.
  const powerBlock = powersBlock(settings.extensions?.powers);
  if (powerBlock) push(sub(powerBlock));

  // Standalone worlds switched on in Settings → Worlds always contribute their rules as a setting block.
  if (worldRules.length > 0) {
    const names = [...new Set(activeWorlds.map((w) => w.name.trim()).filter(Boolean))].join(', ');
    const descs = activeWorlds
      .map((w) => w.description.trim())
      .filter(Boolean)
      .map((d) => sub(d));
    const lines = worldRules.map((e) => {
      const name = e.name.trim();
      const text = sub(e.content).trim();
      return name && !/^entry \d+$/i.test(name) ? `- ${name}: ${text}` : `- ${text}`;
    });
    push(
      [
        `[World setting${names ? ` — ${names}` : ''}]`,
        ...descs,
        'This world is the setting of the story and its rules are always true. Weave them into the scene naturally; never list them, quote them or mention a "setting" or "worldbook".',
        ...lines,
      ].join('\n'),
    );
  }

  for (const e of scan.before) push(sub(e.content));

  const def: string[] = [];
  if (char.description.trim()) def.push(`${char.name}'s description: ${sub(char.description).trim()}`);
  if (char.personality.trim()) def.push(`${char.name}'s personality: ${sub(char.personality).trim()}`);
  if (char.scenario.trim()) def.push(`Scenario: ${sub(char.scenario).trim()}`);
  if (settings.userDescription.trim()) def.push(`${userName}'s persona: ${sub(settings.userDescription).trim()}`);
  if (def.length) push(def.join('\n'));

  for (const e of scan.after) push(sub(e.content));

  if (preset.includeExamples && char.mesExample.trim()) {
    const ex = sub(char.mesExample).trim();
    push(/^<START>/i.test(ex) ? ex : `<START>\n${ex}`);
  }

  /* ---------- prompt blocks (preset modules) ----------
   * Each block is a mini prompt with a role and a placement, like SillyTavern's prompt manager:
   *   main + system      → stacked inside the main system message, in list order
   *   main + user/AI     → its own message right after the system prompt, before the chat history
   *   chat + any role    → injected between messages at `depth` (0 = right after the newest message)
   */
  const preMessages: PromptMessage[] = [];
  const blockInjections: Injection[] = [];
  preset.blocks.forEach((raw, index) => {
    const b = normalizeBlock(raw);
    if (!b.enabled || !b.content.trim()) return;
    const content = sub(b.content);
    if (b.mode === 'chat') {
      blockInjections.push({ content, role: b.role, depth: b.depth, order: 400 + index });
    } else if (b.role === 'system') {
      push(content);
    } else {
      preMessages.push({ role: b.role, content });
    }
  });

  // Length control: always injected as an extra rule. Minimum 300 words so replies stay substantial;
  // an optional floor (minWords, 0 = off) turns "at most N" into "between M and N".
  const maxWords = Math.max(300, Math.round(Number(settings.maxWords) || 600));
  const minRaw = Math.round(Number(settings.minWords) || 0);
  const minWords = minRaw > 0 ? Math.max(50, Math.min(minRaw, maxWords - 50)) : 0;
  const lengthRange = minWords > 0 ? `${minWords}–${maxWords} words` : `at most ${maxWords} words`;
  push(
    sub(
      minWords > 0
        ? `Length: keep {{char}}'s reply between ${minWords} and at most ${maxWords} words — at least ${minWords}, never more than ${maxWords}. HARD LIMIT: a reply shorter than ${minWords} words or longer than ${maxWords} words is a failed reply. Aim for the middle of the range, count the words before you finish, and make every paragraph count — end on a beat that invites {{user}} to respond.`
        : `Length: keep {{char}}'s reply to at most ${maxWords} words. HARD LIMIT: a reply longer than ${maxWords} words is a failed reply. Count the words before you finish, make every paragraph count, and end on a beat that invites {{user}} to respond.`,
    ),
  );

  // Voice balance: a concrete dialogue quota (50% by default) — the single biggest reason replies
  // come back as all-action narration is that nothing ever demanded spoken lines.
  const share = Math.max(0, Math.min(100, Math.round(Number(settings.dialogueShare ?? 50))));
  const voiceRule = input.voice !== false && share > 0;
  if (voiceRule) {
    push(
      sub(
        `Voice balance (strict): at least ${share}% of this reply's words must be {{char}} speaking out loud in double quotes — several separate spoken lines (answers, questions, teasing, hesitations, pushback), not one quoted phrase buried in narration. Narration only frames the dialogue. If the beat can be answered with speech, {{char}} says it in quotes; an action-only reply is a failed reply.`,
      ),
    );
  }

  if (input.extraSystem?.trim()) push(sub(input.extraSystem));

  const system = parts.join('\n\n');

  /* ---------- depth injections ---------- */
  const injections: Injection[] = [...blockInjections];
  let order = 0;
  if (voiceRule) {
    // last thing the model reads (before the jailbreak / post-history notes) — a short final check
    injections.push({
      content: sub(
        `[Voice check] Before you finish: count {{char}}'s spoken lines. There must be at least two separate lines in double quotes, and dialogue should make up about ${share}% of the reply. If what you wrote is only action and description, add {{char}}'s actual words now.`,
      ),
      role: 'system',
      depth: 0,
      order: -2,
    });
  }
  // Hard length reminder at the very end of the context — models follow the last instruction far more reliably.
  injections.push({
    content: sub(
      minWords > 0
        ? `[Length check] Before you finish: count the words in this reply. It MUST be ${lengthRange} — at least ${minWords}, no more than ${maxWords}. If it is shorter, expand the scene with action and dialogue; if it is longer, trim it. Do not send a reply outside ${lengthRange}.`
        : `[Length check] Before you finish: count the words in this reply. It MUST NOT exceed ${maxWords} words. If it is longer, trim it. Do not send a reply over ${maxWords} words.`,
    ),
    role: 'system',
    depth: 0,
    order: -1.5,
  });
  // Powers reminder at depth 0: the rules must survive to the end of the context where models pay attention.
  const powerReminder = powersReminder(settings.extensions?.powers);
  if (powerReminder) {
    injections.push({ content: sub(powerReminder), role: 'system', depth: 0, order: -6 });
  }
  if (input.state?.tracker?.trim()) {
    injections.push({ content: sub(input.state.tracker), role: 'system', depth: 0, order: -4 });
  }
  if (input.state?.rpg?.trim()) {
    injections.push({ content: sub(input.state.rpg), role: 'system', depth: 0, order: -3 });
  }
  if (input.state?.scheme?.trim()) {
    injections.push({ content: sub(input.state.scheme), role: 'system', depth: 0, order: -5 });
  }
  if (input.tailSystem?.trim()) {
    injections.push({ content: sub(input.tailSystem), role: 'system', depth: 0, order: -1 });
  }
  const jail = preset.jailbreak;
  if (jail.enabled && jail.content.trim()) {
    injections.push({ content: sub(jail.content), role: 'system', depth: 0, order: order++ });
  }
  if (char.postHistoryInstructions.trim()) {
    injections.push({ content: sub(char.postHistoryInstructions), role: 'system', depth: 0, order: order++ });
  }
  for (const e of scan.depth) {
    injections.push({ content: sub(e.content), role: e.role, depth: Math.max(0, e.depth), order: 1000 + e.insertionOrder });
  }
  if (char.depthPrompt?.prompt.trim()) {
    injections.push({
      content: sub(char.depthPrompt.prompt),
      role: char.depthPrompt.role,
      depth: Math.max(0, char.depthPrompt.depth),
      order: 2000,
    });
  }
  const note = preset.authorNote;
  if (note.enabled && note.content.trim()) {
    const interval = Math.max(1, Math.round(note.interval || 1));
    const userTurns = history.filter((h) => h.role === 'user').length;
    if (interval === 1 || userTurns % interval === 0) {
      injections.push({
        content: sub(note.content),
        role: note.role,
        depth: Math.max(0, note.depth),
        order: 3000,
      });
    }
  }

  /* ---------- history + token budget ---------- */
  const maxOut = Math.max(64, Math.round(settings.generation.maxTokens));
  const budget = settings.contextTokens > 0 ? Math.max(512, settings.contextTokens - maxOut - 64) : Infinity;

  const preTokens = preMessages.reduce((n, m) => n + estimateTokens(m.content) + 4, 0);
  const systemTokens = estimateTokens(system) + 12 + preTokens;
  const injectionTokens = injections.reduce((n, i) => n + estimateTokens(i.content) + 4, 0);
  const historyTotal = history.length;

  const kept: PromptMessage[] = history.map((h) => ({ role: h.role, content: sub(h.content) }));
  const historyTokens = () => kept.reduce((n, m) => n + estimateTokens(m.content) + 4, 0);

  let dropped = 0;
  while (kept.length > 1 && systemTokens + injectionTokens + historyTokens() > budget) {
    kept.shift();
    dropped++;
  }
  // A single huge message can still exceed the budget; hard-truncate the oldest content.
  if (kept.length >= 1 && systemTokens + injectionTokens + historyTokens() > budget && Number.isFinite(budget)) {
    const room = Math.max(200, budget - systemTokens - injectionTokens - 4);
    const chars = Math.floor(room * 3.6);
    for (let i = 0; i < kept.length - 1; i++) {
      if (kept[i].content.length > chars) kept[i] = { ...kept[i], content: kept[i].content.slice(0, chars) + '…' };
    }
  }

  /* ---------- recap (Summarize extension): sits just before the oldest kept message ---------- */
  if (input.summary?.text.trim()) {
    injections.push({
      content: sub(`[Recap of the story so far — the older messages were condensed]\n${input.summary.text.trim()}`),
      role: input.summary.role ?? 'system',
      // depth is counted from the end: kept.length puts it in front of kept[0]
      depth: kept.length,
      order: 350,
    });
  }

  /* ---------- final assembly with depth-ordered injections ---------- */
  const base: PromptMessage[] = [];
  if (system) base.push({ role: 'system', content: system });
  base.push(...preMessages);
  base.push(...kept);

  // depth 0 = after the last message, 1 = before the last, 2 = before that, …
  // Positions are computed against the un-injected array and grouped so ties keep `order` ascending.
  const origLen = base.length;
  const byIndex = new Map<number, Injection[]>();
  for (const inj of injections) {
    const target = clamp(origLen - inj.depth, system ? 1 : 0, origLen);
    const list = byIndex.get(target);
    if (list) list.push(inj);
    else byIndex.set(target, [inj]);
  }
  const messages: PromptMessage[] = [];
  for (let i = 0; i <= origLen; i++) {
    const list = byIndex.get(i);
    if (list) {
      list.sort((a, b) => a.order - b.order);
      for (const inj of list) messages.push({ role: inj.role, content: inj.content });
    }
    if (i < origLen) messages.push(base[i]);
  }

  const promptTokens = messages.reduce((n, m) => n + estimateTokens(m.content) + 4, 0);

  const stats: PromptStats = {
    promptTokens,
    systemTokens,
    historyKept: kept.length,
    historyTotal,
    dropped,
    loreMatched: [...worldRules.map((e) => e.name || e.id), ...scan.matched],
    injections: injections.length,
    budget: Number.isFinite(budget) ? budget : 0,
  };

  return { messages, stats, system };
}
