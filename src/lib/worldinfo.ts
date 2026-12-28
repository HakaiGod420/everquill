import type { LoreEntry } from '../types';

export interface LoreScanResult {
  before: LoreEntry[];
  after: LoreEntry[];
  depth: LoreEntry[];
  /** Names of every activated entry, in insertion order. */
  matched: string[];
}

function entryMatches(entry: LoreEntry, corpus: string): boolean {
  const hay = entry.caseSensitive ? corpus : corpus.toLowerCase();
  const has = (key: string) => {
    const k = entry.caseSensitive ? key : key.toLowerCase();
    return k.length > 0 && hay.includes(k);
  };
  const primary = entry.keys.filter((k) => k.trim().length > 0);
  const secondary = entry.secondaryKeys.filter((k) => k.trim().length > 0);
  if (primary.length === 0) return false;
  const primaryHit = primary.some(has);
  if (!primaryHit) return false;
  if (entry.selective && secondary.length > 0) return secondary.some(has);
  return true;
}

/**
 * World-info scan. Constant entries always activate; keyword entries activate when any key
 * appears in `corpus`. With `recursive`, activated content is appended to the corpus for
 * up to three passes so chained entries can fire.
 */
export function scanLorebook(
  entries: LoreEntry[],
  corpus: string,
  opts: { recursive?: boolean; tokenBudget?: number } = {},
): LoreScanResult {
  const sorted = [...entries].sort((a, b) => a.insertionOrder - b.insertionOrder);
  const active = new Set<string>();
  let scanText = corpus;

  for (const e of sorted) {
    if (e.enabled && e.constant && e.content.trim()) {
      active.add(e.id);
      if (opts.recursive) scanText += `\n${e.content}`;
    }
  }

  const passes = opts.recursive ? 3 : 1;
  for (let pass = 0; pass < passes; pass++) {
    let changed = false;
    for (const e of sorted) {
      if (!e.enabled || active.has(e.id) || !e.content.trim()) continue;
      if (entryMatches(e, scanText)) {
        active.add(e.id);
        if (opts.recursive) scanText += `\n${e.content}`;
        changed = true;
      }
    }
    if (!changed) break;
  }

  const budget = opts.tokenBudget && opts.tokenBudget > 0 ? opts.tokenBudget : Infinity;
  const before: LoreEntry[] = [];
  const after: LoreEntry[] = [];
  const depth: LoreEntry[] = [];
  const matched: string[] = [];
  let used = 0;

  for (const e of sorted) {
    if (!active.has(e.id)) continue;
    const cost = Math.ceil(e.content.length / 3.8);
    if (used + cost > budget) continue;
    used += cost;
    matched.push(e.name || e.keys[0] || e.id);
    if (e.position === 'before') before.push(e);
    else if (e.position === 'after') after.push(e);
    else depth.push(e);
  }

  return { before, after, depth, matched };
}

/** The text a lorebook scans: the last `scanDepth` visible chat messages. */
export function loreCorpus(messages: { content: string; hidden?: boolean }[], scanDepth: number): string {
  const visible = messages.filter((m) => !m.hidden);
  const tail = visible.slice(-Math.max(1, scanDepth));
  return tail.map((m) => m.content).join('\n');
}
