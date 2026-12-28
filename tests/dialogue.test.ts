import { describe, expect, it } from 'vitest';
import { scanQuoteRuns } from '../src/lib/dialogue';

const join = (runs: { text: string; tinted: boolean }[]) => runs.map((r) => (r.tinted ? `[${r.text}]` : r.text)).join('');

describe('scanQuoteRuns (dialogue tinting state machine)', () => {
  it('tints complete quoted speech and leaves narration alone', () => {
    const out = scanQuoteRuns('*She smiles.* "You came back." *A beat.*');
    expect(join(out.runs)).toBe('*She smiles.* ["You came back."] *A beat.*');
    expect(out.state).toBeNull();
  });

  it('carries an open quote across text nodes — quotes with **bold** / *italic* inside stay tinted', () => {
    // what marked produces for: *She grins.* "Asking Mommy for **me** for Christmas."
    const a = scanQuoteRuns('*She grins.* "Asking Mommy for ', null);
    const b = scanQuoteRuns('me', a.state);
    const c = scanQuoteRuns(' for Christmas." *She winks.*', b.state);
    expect(join(a.runs)).toBe('*She grins.* ["Asking Mommy for ]');
    expect(a.state).toBe('straight');
    expect(join(b.runs)).toBe('[me]');
    expect(b.state).toBe('straight');
    expect(join(c.runs)).toBe('[ for Christmas."] *She winks.*');
    expect(c.state).toBeNull();
  });

  it('handles curly quotes and guillemets the same way', () => {
    expect(join(scanQuoteRuns('“Hello *there*', null).runs)).toBe('[“Hello *there*]');
    expect(join(scanQuoteRuns('friend,” she said.', 'curly').runs)).toBe('[friend,”] she said.');
    expect(join(scanQuoteRuns('«Oui', null).runs)).toBe('[«Oui]');
    expect(join(scanQuoteRuns(', merci» ensuite', 'guillemet').runs)).toBe('[, merci»] ensuite');
  });

  it('keeps other quote marks inside speech as part of it', () => {
    const out = scanQuoteRuns('"She said “no” and left." Then silence.', null);
    expect(join(out.runs)).toBe('["She said “no” and left."] Then silence.');
    expect(out.state).toBeNull();
  });

  it('a line break abandons an open quote so a stray " never colours the rest', () => {
    const out = scanQuoteRuns('He said "wait\nthen everything was dark', null);
    // the tinted run ends before the line break: the newline itself is plain text
    expect(join(out.runs)).toBe('He said ["wait]\nthen everything was dark');
    expect(out.state).toBeNull();
    // an unmatched closing mark outside speech is ignored
    expect(join(scanQuoteRuns('5” of rain', null).runs)).toBe('5” of rain');
  });

  it('two quotes in one node produce four alternating runs', () => {
    const out = scanQuoteRuns('"A" and "B"', null);
    expect(out.runs.map((r) => [r.text, r.tinted])).toEqual([
      ['"A"', true],
      [' and ', false],
      ['"B"', true],
    ]);
    expect(out.state).toBeNull();
  });
});
