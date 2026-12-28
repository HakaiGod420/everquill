import { describe, expect, it } from 'vitest';
import { PRESET_REV, builtinPresets, refreshBuiltinPresets } from '../src/lib/presets';
import type { Preset } from '../src/types';

describe('built-in preset defaults', () => {
  it('ships the dialogue-forward rule enabled on the roleplay presets', () => {
    const byId = Object.fromEntries(builtinPresets().map((p) => [p.id, p]));
    for (const id of ['immersive', 'unfiltered']) {
      const block = byId[id].blocks.find((b) => b.id === 'dialogue');
      expect(block, `${id} has the dialogue block`).toBeTruthy();
      expect(block!.enabled).toBe(true);
      expect(block!.content).toMatch(/half/i);
      expect(block!.content).toMatch(/speaking out loud in double quotes/i);
      expect(block!.rev).toBe(2);
    }
    expect(byId.immersive.systemPrompt).toMatch(/at least half of each reply/i);
    expect(byId.unfiltered.systemPrompt).toMatch(/about half of every reply/i);
    expect(byId.immersive.rev).toBe(PRESET_REV);
    expect(byId.minimal.blocks.every((b) => !b.enabled)).toBe(true);
  });

  it('upgrades a library block whose rev is older, keeping the user’s enabled choice', () => {
    const fresh = builtinPresets();
    const base = fresh.find((p) => p.id === 'immersive')!;
    const freshDialogue = base.blocks.find((b) => b.id === 'dialogue')!;
    const oldPreset: Preset = {
      ...base,
      rev: 2,
      blocks: base.blocks.map((b) => (b.id === 'dialogue' ? { ...b, content: 'old weak wording', rev: 1, enabled: false } : b)),
    };
    const [up] = refreshBuiltinPresets([oldPreset], fresh);
    const d = up.blocks.find((b) => b.id === 'dialogue')!;
    expect(d.content).toBe(freshDialogue.content);
    expect(d.rev).toBe(2);
    expect(d.enabled).toBe(false); // the user's switch stays as set
    expect(up.rev).toBe(PRESET_REV);
  });

  it('upgrades saved built-in presets with new blocks without overwriting user edits or custom presets', () => {
    const fresh = builtinPresets();
    // simulate a preset saved before the dialogue block existed, with an edit to one block
    const oldImmersive: Preset = {
      ...fresh.find((p) => p.id === 'immersive')!,
      rev: undefined,
      systemPrompt: 'my edited prompt',
      blocks: fresh
        .find((p) => p.id === 'immersive')!
        .blocks.filter((b) => b.id !== 'dialogue')
        .map((b) => (b.id === 'literary' ? { ...b, content: 'my literary edit', enabled: false } : b)),
    };
    const custom: Preset = {
      ...structuredClone(fresh.find((p) => p.id === 'immersive')!),
      id: 'preset_custom',
      name: 'Noir Mystery',
      builtin: false,
      rev: undefined,
      blocks: [],
    };
    const upgraded = refreshBuiltinPresets([oldImmersive, custom], fresh);
    const gotImmersive = upgraded.find((p) => p.id === 'immersive')!;
    const gotCustom = upgraded.find((p) => p.id === 'preset_custom')!;

    // new block appended and enabled, rev bumped
    expect(gotImmersive.blocks.find((b) => b.id === 'dialogue')?.enabled).toBe(true);
    expect(gotImmersive.rev).toBe(PRESET_REV);
    // user edits survived
    expect(gotImmersive.systemPrompt).toBe('my edited prompt');
    expect(gotImmersive.blocks.find((b) => b.id === 'literary')).toMatchObject({ content: 'my literary edit', enabled: false });
    // already-current presets are returned untouched
    expect(gotImmersive.blocks.filter((b) => b.id === 'dialogue')).toHaveLength(1);
    // custom presets never change
    expect(gotCustom).toEqual([custom][0]);
    // running it twice is a no-op
    expect(refreshBuiltinPresets(upgraded, fresh)).toEqual(upgraded);
  });
});
