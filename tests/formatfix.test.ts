import { describe, expect, it } from 'vitest';
import { DEFAULT_FORMAT_FIX, fixFormatting } from '../src/lib/formatfix';
import type { FormatFixConfig } from '../src/types';

const cfg: FormatFixConfig = { ...DEFAULT_FORMAT_FIX, enabled: true };
const fix = (text: string, over: Partial<FormatFixConfig> = {}) => fixFormatting(text, { ...cfg, ...over });

describe('formatting fix — bold', () => {
  it('closes an unclosed ** at the end of its paragraph', () => {
    expect(fix('**She leans in and whispers.').text).toBe('**She leans in and whispers.**');
  });

  it('drops a stray ** trailing the paragraph (and the space before it)', () => {
    expect(fix('She smiles and steps back. **').text).toBe('She smiles and steps back.');
  });

  it('leaves balanced bold alone', () => {
    const s = '**She smiles.** Then she looks away.';
    const r = fix(s);
    expect(r.text).toBe(s);
    expect(r.fixes).toBe(0);
  });

  it('handles each paragraph separately', () => {
    expect(fix('**First one.\n\nSecond **fine** here.').text).toBe('**First one.**\n\nSecond **fine** here.');
  });
});

describe('formatting fix — italics', () => {
  it('closes an unclosed * at the end of the paragraph', () => {
    expect(fix('*She trembles and looks away.').text).toBe('*She trembles and looks away.*');
  });

  it('never touches "* item" bullet lines', () => {
    const s = '* one thing\n* another thing\n* a third';
    expect(fix(s).text).toBe(s);
  });

  it('handles ***bold italic*** without breaking it', () => {
    const ok = '***She smiles.***';
    expect(fix(ok).text).toBe(ok);
    // stray extra star at the end of a bold-italic run is removed
    expect(fix('**She smiles.***').text).toBe('**She smiles.**');
  });
});

describe('formatting fix — quotes', () => {
  it('closes an unclosed straight quote at the end of the paragraph', () => {
    expect(fix('She blushed. "I never said that.').text).toBe('She blushed. "I never said that."');
  });

  it('drops a stray quote trailing the paragraph', () => {
    expect(fix('She shook her head."').text).toBe('She shook her head.');
  });

  it('closes curly quotes and removes a trailing stray closing quote', () => {
    expect(fix('“Come here.').text).toBe('“Come here.”');
    expect(fix('She left the room.”').text).toBe('She left the room.');
  });

  it('collapses doubled "" quotes', () => {
    expect(fix('""Hello there""').text).toBe('"Hello there"');
  });

  it('fixes a missing closing quote inside a paragraph', () => {
    expect(fix('"I won\'t," she said, "not today.').text).toBe('"I won\'t," she said, "not today."');
  });
});

describe('formatting fix — safety & options', () => {
  it('never touches inline code or fenced blocks', () => {
    expect(fix('`**not bold` and **open').text).toBe('`**not bold` and **open**');
    const fenced = '```\n**unclosed *quote\n```';
    expect(fix(fenced).text).toBe(fenced);
  });

  it('does nothing when the extension is disabled or every repair is off', () => {
    const broken = '**She leans in.';
    expect(fixFormatting(broken, { ...cfg, enabled: false }).text).toBe(broken);
    expect(fix(broken, { bold: false, italics: false, quotes: false }).text).toBe(broken);
  });

  it('respects individual switches', () => {
    expect(fix('**She leans in. "Hi.', { bold: false }).text).toBe('**She leans in. "Hi."');
    expect(fix('**She leans in. "Hi.', { quotes: false }).text).toBe('**She leans in. "Hi.**');
  });

  it('leaves clean prose untouched and counts nothing', () => {
    const clean = '**She smiles.** "You came back," she says, *relieved*.';
    const r = fix(clean);
    expect(r.text).toBe(clean);
    expect(r.fixes).toBe(0);
  });

  it('closes a quote before the bold marker when a paragraph ends inside both', () => {
    expect(fix('**She leans in and whispers. "Come closer.').text).toBe('**She leans in and whispers. "Come closer."**');
    expect(fix('**She smiles."').text).toBe('**She smiles.**');
  });
});
