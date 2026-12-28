import type { FormatFixConfig } from '../types';

/**
 * Formatting-fix extension (pure text post-processing, runs on a finished reply when enabled).
 *
 * Models in roleplay slip on small markdown details: an unclosed **bold**, a stray * before a
 * newline, or a missing closing "quote". One missing marker makes the rest of the message bold,
 * italic or tinted as dialogue, which looks broken. This module balances those markers per
 * paragraph:
 *  - `**` pairs (bold): an odd count is closed at the end of the paragraph, or — when the last
 *    marker sits at the very end — dropped as a stray.
 *  - single `*` runs (italics): the same, with `* item` bullet lines ignored.
 *  - straight "quotes": an unmatched quote is closed at the end of the paragraph (or dropped when
 *    it trails the paragraph), and `""` collapses to one quote. Curly “ ” pairs are balanced too.
 * Code (fenced blocks and `inline` spans) is never touched. Everything is local and deterministic.
 */

export const DEFAULT_FORMAT_FIX: FormatFixConfig = {
  enabled: false,
  bold: true,
  italics: true,
  quotes: true,
};

export interface FormatFixResult {
  text: string;
  fixes: number;
}

interface Edit {
  at: number;
  del: number;
  insert: string;
}

function applyEdits(text: string, edits: Edit[]): string {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.at - a.at)) {
    out = out.slice(0, e.at) + e.insert + out.slice(e.at + e.del);
  }
  return out;
}

function maskCode(text: string): Uint8Array {
  const mask = new Uint8Array(text.length);
  for (const m of text.matchAll(/`[^`\n]*`/g)) {
    const start = m.index ?? 0;
    for (let i = start; i < start + m[0].length; i++) mask[i] = 1;
  }
  return mask;
}

/** Balances *bold* / *italic* markers of one paragraph. */
function fixStars(block: string, cfg: FormatFixConfig): FormatFixResult {
  if (!cfg.bold && !cfg.italics) return { text: block, fixes: 0 };
  const mask = maskCode(block);
  const runs: { start: number; len: number }[] = [];
  let i = 0;
  while (i < block.length) {
    if (block[i] === '*' && !mask[i]) {
      let j = i;
      while (j < block.length && block[j] === '*' && !mask[j]) j++;
      const len = j - i;
      // "* item" at the start of a line is a bullet point, not an italic marker
      const lineStart = i === 0 || block[i - 1] === '\n';
      const bullet = len === 1 && lineStart && (block[i + 1] === ' ' || block[i + 1] === '\t');
      if (!bullet) runs.push({ start: i, len });
      i = j;
    } else i++;
  }

  // A run of L stars = floor(L/2) bold pairs from the start, plus one italic star when L is odd
  // (so ***bold italic*** = pair + single at both ends).
  let boldPairs = 0;
  let lastBoldAt = -1;
  let italics = 0;
  let lastItalicAt = -1;
  for (const r of runs) {
    const pairs = Math.floor(r.len / 2);
    boldPairs += pairs;
    if (pairs > 0) lastBoldAt = r.start + 2 * (pairs - 1);
    if (r.len % 2 === 1) {
      italics++;
      lastItalicAt = r.start + 2 * pairs;
    }
  }

  const edits: Edit[] = [];
  let fixes = 0;
  const atEnd = (pos: number, span: number) => block.slice(pos + span).trim() === '';
  // remove a trailing marker (plus the whitespace around it) without leaving a dangling space
  const dropTrailing = (pos: number) => {
    const keep = block.slice(0, pos).replace(/[ \t]+$/, '').length;
    edits.push({ at: keep, del: block.length - keep, insert: '' });
  };

  if (cfg.bold && boldPairs % 2 === 1 && lastBoldAt >= 0) {
    if (atEnd(lastBoldAt, 2)) dropTrailing(lastBoldAt);
    else edits.push({ at: block.length, del: 0, insert: '**' });
    fixes++;
  }
  if (cfg.italics && italics % 2 === 1 && lastItalicAt >= 0) {
    if (atEnd(lastItalicAt, 1)) dropTrailing(lastItalicAt);
    else edits.push({ at: block.length, del: 0, insert: '*' });
    fixes++;
  }
  return { text: edits.length ? applyEdits(block, edits) : block, fixes };
}

function fixQuotes(block: string): FormatFixResult {
  let text = block;
  let fixes = 0;

  const positions = (s: string, ch: string) => {
    const mask = maskCode(s);
    const list: number[] = [];
    for (let i = 0; i < s.length; i++) if (s[i] === ch && !mask[i]) list.push(i);
    return list;
  };

  // `""` (two adjacent quotes, maybe a stray space) is never intentional in prose — collapse it
  for (let guard = 0; guard < 20; guard++) {
    const mask = maskCode(text);
    let hit = -1;
    for (let i = 0; i < text.length - 1; i++) {
      if (text[i] === '"' && !mask[i] && (text[i + 1] === '"' || (text[i + 1] === ' ' && text[i + 2] === '"' && !mask[i + 2]))) {
        hit = i;
        break;
      }
    }
    if (hit < 0) break;
    const del = text[hit + 1] === '"' ? 1 : 2;
    text = text.slice(0, hit + 1) + text.slice(hit + 1 + del);
    fixes++;
  }

  // straight double quotes
  const dq = positions(text, '"');
  if (dq.length % 2 === 1) {
    const last = dq[dq.length - 1];
    if (text.slice(last + 1).trim() === '') text = text.slice(0, last).replace(/[ \t]+$/, '');
    else text += '"';
    fixes++;
  }

  // curly quotes: an opened “ without its ” gets closed; a trailing stray ” is removed
  const opens = positions(text, '“');
  const closes = positions(text, '”');
  if (opens.length > closes.length) {
    text += '”'.repeat(opens.length - closes.length);
    fixes += opens.length - closes.length;
  } else if (closes.length > opens.length) {
    const last = closes[closes.length - 1];
    if (text.slice(last + 1).trim() === '') {
      text = text.slice(0, last).replace(/[ \t]+$/, '');
      fixes++;
    }
  }

  return { text, fixes };
}

function fixParagraph(block: string, cfg: FormatFixConfig): FormatFixResult {
  // Quotes first, then emphasis: a paragraph that ends inside both a quote and **bold** gets closed
  // as `…."**` (quote closed before the bold marker) instead of `…".**`.
  let text = block;
  let fixes = 0;
  if (cfg.quotes) {
    const q = fixQuotes(text);
    text = q.text;
    fixes += q.fixes;
  }
  const s = fixStars(text, cfg);
  return { text: s.text, fixes: fixes + s.fixes };
}

/** Applies the enabled formatting repairs to a reply. Returns the fixed text and how many repairs were made. */
export function fixFormatting(text: string, cfg: FormatFixConfig): FormatFixResult {
  if (!text || !cfg.enabled || (!cfg.bold && !cfg.italics && !cfg.quotes)) return { text, fixes: 0 };

  const lines = text.split('\n');
  const out: string[] = [];
  let block: string[] = [];
  let inFence = false;
  let fixes = 0;

  const flush = () => {
    if (block.length === 0) return;
    const r = fixParagraph(block.join('\n'), cfg);
    out.push(r.text);
    fixes += r.fixes;
    block = [];
  };

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      flush();
      out.push(line);
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (line.trim() === '') {
      flush();
      out.push(line);
    } else {
      block.push(line);
    }
  }
  flush();

  return { text: out.join('\n'), fixes };
}
