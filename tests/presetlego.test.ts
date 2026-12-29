import { describe, expect, it } from 'vitest';
import { collectLegoPieces, presetFromLegoPieces } from '../src/lib/presetlego';
import { blankPreset, builtinPresets, freshBlock } from '../src/lib/presets';
import type { Preset } from '../src/types';

const preset = (name: string, blocks: Array<{ label?: string; content: string }>): Preset => ({
  ...blankPreset(name),
  builtin: false,
  blocks: blocks.map((b) => ({ ...freshBlock(b.label ?? 'Rule'), content: b.content })),
});

describe('preset LEGO — collecting saved rules', () => {
  it('collects non-empty rules from all presets, de-duplicated with source preset names', () => {
    const a = preset('Alpha', [{ label: 'Style', content: 'Write richly.' }, { label: 'Empty', content: '   ' }]);
    const b = preset('Beta', [
      { label: 'Style', content: 'Write richly.' }, // same rule → dedupe, adds source
      { label: 'Pacing', content: 'Never stall the scene.' },
    ]);
    const pieces = collectLegoPieces([a, b]);
    expect(pieces).toHaveLength(2);
    expect(pieces[0]).toMatchObject({ label: 'Style', content: 'Write richly.', sources: ['Alpha', 'Beta'] });
    expect(pieces[1]).toMatchObject({ label: 'Pacing', content: 'Never stall the scene.', sources: ['Beta'] });
    expect(pieces.every((p) => p.content.trim().length > 0)).toBe(true);
  });

  it('keeps role, mode and depth of each piece and reads every built-in preset too', () => {
    const block = freshBlock('Deep rule');
    const p = { ...blankPreset('Custom'), blocks: [{ ...block, content: 'Remember this.', role: 'user' as const, mode: 'chat' as const, depth: 3 }] };
    const one = collectLegoPieces([p]);
    expect(one[0]).toMatchObject({ label: 'Deep rule', role: 'user', mode: 'chat', depth: 3, sources: ['Custom'] });

    const builtin = collectLegoPieces(builtinPresets());
    expect(builtin.length).toBeGreaterThan(5);
    expect(builtin.some((x) => x.sources.length >= 1 && x.sources[0].length > 0)).toBe(true);
  });
});

describe('preset LEGO — building a new preset', () => {
  it('copies picked pieces as enabled fresh blocks in order, with a name and default prompt', () => {
    const alpha = preset('Alpha', [{ label: 'Style', content: 'Write richly.' }, { label: 'Pacing', content: 'Never stall the scene.' }]);
    const pieces = collectLegoPieces([alpha]);
    const made = presetFromLegoPieces('LEGO mix', [pieces[1], pieces[0]]);
    expect(made.name).toBe('LEGO mix');
    expect(made.builtin).toBeFalsy();
    expect(made.blocks.map((b) => b.label)).toEqual(['Pacing', 'Style']);
    expect(made.blocks.map((b) => b.content)).toEqual(['Never stall the scene.', 'Write richly.']);
    expect(made.blocks.every((b) => b.enabled)).toBe(true);
    // fresh ids, distinct from the source blocks
    expect(made.blocks[0].id).not.toBe(alpha.blocks[1].id);
    expect(made.systemPrompt.length).toBeGreaterThan(20);
  });

  it('falls back to a default name and handles an empty pick', () => {
    const made = presetFromLegoPieces('   ', []);
    expect(made.name).toBe('Mixed preset');
    expect(made.blocks).toEqual([]);
  });
});
