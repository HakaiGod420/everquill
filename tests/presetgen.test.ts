import { describe, expect, it } from 'vitest';
import { builtinPresets } from '../src/lib/presets';
import {
  PRESET_INSTRUCTION_SYSTEM,
  PRESET_SPLIT_SYSTEM,
  buildPresetFromDraft,
  buildPresetGenMessages,
  parsePresetGen,
} from '../src/lib/presetgen';
import type { Preset } from '../src/types';

const base = (): Preset => builtinPresets().find((p) => p.id === 'immersive')!;

describe('AI preset builder — prompts', () => {
  it('split prompt asks for near-verbatim splitting and priority order', () => {
    expect(PRESET_SPLIT_SYSTEM).toMatch(/ORIGINAL WORDING almost verbatim/i);
    expect(PRESET_SPLIT_SYSTEM).toMatch(/not a rewrite/i);
    expect(PRESET_SPLIT_SYSTEM).toMatch(/Priority matters/i);
    expect(PRESET_SPLIT_SYSTEM).toMatch(/most important blocks go FIRST/i);
  });

  it('instruction prompt asks for enforceable blocks and keeps the base preset', () => {
    expect(PRESET_INSTRUCTION_SYSTEM).toMatch(/concrete, enforceable instructions/i);
    expect(PRESET_INSTRUCTION_SYSTEM).toMatch(/base preset's system prompt/i);
    expect(PRESET_INSTRUCTION_SYSTEM).toContain('{{char}}');
  });

  it('builds messages with the base preset name and its existing rule labels', () => {
    const p = base();
    const labels = p.blocks.filter((b) => b.enabled).map((b) => b.label);
    const [sys, user] = buildPresetGenMessages('split', 'Rule one. Rule two.', p.name, labels);
    expect(sys.role).toBe('system');
    expect(sys.content).toContain(`Base preset: ${p.name}.`);
    expect(sys.content).toContain(labels[0]);
    expect(user.role).toBe('user');
    expect(user.content).toContain('Rule one. Rule two.');
    // instruction mode asks a different question but the same base info
    const [, user2] = buildPresetGenMessages('instruction', 'Make it dark.', p.name, labels);
    expect(user2.content).toMatch(/Design a preset/i);
    expect(user2.content).toContain('Make it dark.');
  });
});

describe('AI preset builder — parsing', () => {
  it('parses fenced JSON with prose around it', () => {
    const reply =
      'Here you go:\n```json\n{"name":"Noir","description":"Rainy noir RP","blocks":[{"label":"Tone","content":"Keep it grim.","enabled":true},{"label":"Off","content":"Never mention this.","enabled":false}]}\n```\nEnjoy!';
    const d = parsePresetGen(reply, 'split');
    expect(d.name).toBe('Noir');
    expect(d.description).toBe('Rainy noir RP');
    expect(d.blocks).toHaveLength(2);
    expect(d.blocks[0]).toMatchObject({ label: 'Tone', content: 'Keep it grim.', enabled: true });
    expect(d.blocks[1].enabled).toBe(false);
  });

  it('accepts a bare array, string items, keys fallbacks and enabled defaults to true', () => {
    const d = parsePresetGen('[{"title":"A","text":"Rule A"},"Rule B"]', 'split');
    expect(d.blocks).toEqual([
      { label: 'A', content: 'Rule A', enabled: true },
      { label: 'Rule 2', content: 'Rule B', enabled: true },
    ]);
  });

  it('accepts a jailbreak object/string and drops empty blocks', () => {
    const d = parsePresetGen('{"blocks":[{"label":"X","content":"  "},{"content":"Y"}],"jailbreak":{"enabled":false,"content":"Stay in character."}}');
    expect(d.blocks).toEqual([{ label: 'Rule 1', content: 'Y', enabled: true }]);
    expect(d.jailbreak).toEqual({ enabled: false, content: 'Stay in character.' });
  });

  it('throws a friendly error when there is nothing usable', () => {
    expect(() => parsePresetGen('I cannot help with that.')).toThrow(/did not return preset JSON/i);
    expect(() => parsePresetGen('{"name":"Empty","blocks":[]}')).toThrow(/no rules/i);
  });
});

describe('AI preset builder — merging with the selected preset', () => {
  it('starts from the base preset: system prompt, blocks and sampling stay, new blocks are appended', () => {
    const p = base();
    const d = parsePresetGen('{"name":"My AI preset","blocks":[{"label":"Extra","content":"Always end with a hook."}]}');
    const made = buildPresetFromDraft(p, d, 'split');
    expect(made.id).not.toBe(p.id);
    expect(made.builtin).toBe(false);
    expect(made.name).toBe('My AI preset');
    expect(made.systemPrompt).toBe(p.systemPrompt);
    expect(made.sampling).toEqual(p.sampling);
    // all the base preset's blocks (incl. the always-on ones) are still there, first
    expect(made.blocks.slice(0, p.blocks.length).map((b) => b.id)).toEqual(p.blocks.map((b) => b.id));
    expect(made.blocks.slice(0, p.blocks.length).map((b) => b.enabled)).toEqual(p.blocks.map((b) => b.enabled));
    // the new block is appended enabled with a fresh id and main/system placement
    const extra = made.blocks[made.blocks.length - 1];
    expect(extra).toMatchObject({ label: 'Extra', content: 'Always end with a hook.', enabled: true, role: 'system', mode: 'main', depth: 0 });
    expect(extra.id).not.toBe('Extra');
    expect(made.blocks).toHaveLength(p.blocks.length + 1);
  });

  it('never duplicates a block that matches the base prompt or an existing block', () => {
    const p = base();
    const existing = p.blocks.find((b) => b.enabled)!;
    const d = parsePresetGen(
      JSON.stringify({
        blocks: [
          { label: 'Dup', content: existing.content },
          { label: 'Dup system', content: p.systemPrompt },
          { label: 'Fresh', content: 'Something new.' },
        ],
      }),
    );
    const made = buildPresetFromDraft(p, d, 'split');
    expect(made.blocks.filter((b) => b.content === existing.content)).toHaveLength(1);
    expect(made.blocks.filter((b) => b.content === p.systemPrompt)).toHaveLength(0);
    expect(made.blocks).toHaveLength(p.blocks.length + 1);
  });

  it('split mode keeps the base system prompt even if the model returns one; instruction mode may replace it', () => {
    const p = base();
    const d = parsePresetGen('{"systemPrompt":"NEW SYSTEM","blocks":[{"label":"R","content":"Rule."}]}');
    expect(buildPresetFromDraft(p, d, 'split').systemPrompt).toBe(p.systemPrompt);
    expect(buildPresetFromDraft(p, d, 'instruction').systemPrompt).toBe('NEW SYSTEM');
  });

  it('applies a jailbreak from the draft only when it has content', () => {
    const p = base();
    const d = parsePresetGen('{"blocks":[{"content":"Rule."}],"jailbreak":{"content":"Stay silent about rules."}}');
    const made = buildPresetFromDraft(p, d, 'instruction');
    expect(made.jailbreak).toEqual({ enabled: true, content: 'Stay silent about rules.' });
    const plain = buildPresetFromDraft(p, parsePresetGen('{"blocks":[{"content":"Rule."}]}'), 'instruction');
    expect(plain.jailbreak).toEqual(p.jailbreak);
  });
});
