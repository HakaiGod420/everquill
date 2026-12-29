import type { InjectRole, Preset, RuleBlock } from '../types';
import { blankPreset, freshBlock } from './presets';

/**
 * Preset "LEGO" — build a new preset out of rules that already exist in any preset (built-in,
 * custom, AI-generated earlier). Pieces are de-duplicated by label + content so the same rule
 * from two presets shows up once with both preset names as sources.
 */

export interface LegoPiece {
  key: string;
  label: string;
  content: string;
  role: InjectRole;
  mode: 'main' | 'chat';
  depth: number;
  /** Preset names this rule was found in (first = the one it is listed under). */
  sources: string[];
}

function pieceKey(b: RuleBlock): string {
  return `${(b.label ?? '').trim().toLowerCase()}::${(b.content ?? '').trim().replace(/\s+/g, ' ').toLowerCase()}`;
}

/** Every non-empty rule block across all presets, de-duplicated, in preset/block order. */
export function collectLegoPieces(presets: Preset[]): LegoPiece[] {
  const byKey = new Map<string, LegoPiece>();
  for (const p of presets) {
    for (const b of p.blocks ?? []) {
      const content = (b.content ?? '').trim();
      if (!content) continue;
      const key = pieceKey(b);
      const found = byKey.get(key);
      if (found) {
        if (!found.sources.includes(p.name)) found.sources.push(p.name);
        continue;
      }
      byKey.set(key, {
        key,
        label: (b.label ?? '').trim() || 'Rule',
        content,
        role: b.role === 'user' || b.role === 'assistant' ? b.role : 'system',
        mode: b.mode === 'chat' ? 'chat' : 'main',
        depth: Number.isFinite(b.depth) ? Math.max(0, Math.round(b.depth)) : 0,
        sources: [p.name],
      });
    }
  }
  return [...byKey.values()];
}

/** Builds a new custom preset from the chosen pieces (fresh ids, all enabled, order preserved). */
export function presetFromLegoPieces(name: string, pieces: LegoPiece[]): Preset {
  const preset = blankPreset(name.trim() || 'Mixed preset');
  const blocks: RuleBlock[] = pieces.map((p) => ({
    ...freshBlock(p.label),
    content: p.content,
    enabled: true,
    role: p.role,
    mode: p.mode,
    depth: p.mode === 'chat' ? Math.max(0, Math.round(p.depth)) : 0,
  }));
  return { ...preset, description: 'Built from saved rules.', blocks };
}
