import { describe, expect, it } from 'vitest';
import { applyMacros, rollDice } from '../src/lib/macros';

const ctx = { char: 'Mirelle', user: 'Hakai' };

describe('applyMacros', () => {
  it('replaces {{user}} and {{char}} case-insensitively', () => {
    expect(applyMacros('{{user}} meets {{char}} — and {{CHAR}} nods at {{User}}.', ctx)).toBe(
      'Hakai meets Mirelle — and Mirelle nods at Hakai.',
    );
  });

  it('leaves unknown macros untouched', () => {
    expect(applyMacros('{{unknown}} and {{char}}', ctx)).toBe('{{unknown}} and Mirelle');
  });

  it('picks from {{random:a,b}} and {{pick:a::b}} deterministically with an rng', () => {
    const first = () => 0;
    const last = () => 0.999;
    expect(applyMacros('{{random:red,green,blue}}', { ...ctx, rng: first })).toBe('red');
    expect(applyMacros('{{random:red,green,blue}}', { ...ctx, rng: last })).toBe('blue');
    expect(applyMacros('{{pick:one::two::three}}', { ...ctx, rng: first })).toBe('one');
    expect(applyMacros('{{pick:one::two::three}}', { ...ctx, rng: last })).toBe('three');
  });

  it('rolls dice', () => {
    // rng 0.5 → floor(0.5*6)+1 = 4 on each d6
    expect(applyMacros('{{roll:2d6+1}}', { ...ctx, rng: () => 0.5 })).toBe('9');
    // rng 0 → every die shows 1
    expect(applyMacros('{{roll:1d20}}', { ...ctx, rng: () => 0 })).toBe('1');
    // rng 0.9999 → max face
    expect(applyMacros('{{roll:3d4-2}}', { ...ctx, rng: () => 0.9999 })).toBe('10');
  });

  it('expands {{newline}} and honours {{trim}}', () => {
    expect(applyMacros('a{{newline}}b', ctx)).toBe('a\nb');
    expect(applyMacros('  {{trim}} spaced {{trim}}  ', ctx)).toBe('spaced');
  });
});

describe('rollDice', () => {
  it('handles plain modifiers and invalid expressions', () => {
    expect(rollDice('5', () => 0)).toBe(5);
    expect(rollDice('d6', () => 0)).toBe(1);
    expect(rollDice('1d6+2-1', () => 0)).toBe(2);
    expect(rollDice('banana')).toBeNull();
    expect(rollDice('2d')).toBeNull();
    expect(rollDice('2d6junk')).toBeNull();
  });
});
