/**
 * Quote scanner behind dialogue tinting (src/lib/markdown.ts decorateDialogue).
 *
 * Why it exists: rendering runs markdown first, so quoted speech that contains *italic*, **bold**,
 * links or code is split across several text nodes (`"You **really** think so?"` → text + <strong> +
 * text). The old per-text-node regex needed both quotes in one node, so those quotes lost their
 * colour. This state machine works per text node and carries the "inside a quote" state across
 * inline elements (the caller resets it at block boundaries / line breaks).
 */

export type QuoteKind = 'straight' | 'curly' | 'guillemet';
/** null = outside a quote, otherwise the quote style that is currently open. */
export type QuoteState = QuoteKind | null;

export interface QuoteRun {
  text: string;
  /** True when the run is part of quoted speech (including the quote marks themselves). */
  tinted: boolean;
}

const OPENER: Record<string, QuoteKind> = { '"': 'straight', '“': 'curly', '«': 'guillemet' };
const CLOSER: Record<QuoteKind, string> = { straight: '"', curly: '”', guillemet: '»' };

/** True if any of the three opening quote marks appears in `text`. */
export function hasQuoteOpener(text: string): boolean {
  for (let i = 0; i < text.length; i++) if (OPENER[text[i]]) return true;
  return false;
}

/**
 * Splits one text node into tinted / untinted runs. `state` is the quote state carried in from the
 * previous node; the returned `state` continues into the next one. A line break abandons an open
 * quote (returns to untinted), so a stray quote can never colour the rest of the message.
 */
export function scanQuoteRuns(text: string, state: QuoteState = null): { runs: QuoteRun[]; state: QuoteState } {
  const runs: QuoteRun[] = [];
  let open: QuoteState = state;
  let tinted = state !== null;
  let segStart = 0;
  let i = 0;

  const flush = (end: number) => {
    if (end > segStart) runs.push({ text: text.slice(segStart, end), tinted });
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n' && open) {
      // the open quote dies at the end of the line
      flush(i);
      open = null;
      tinted = false;
      segStart = i;
      i += 1;
      continue;
    }
    if (!open) {
      const kind = OPENER[ch];
      if (kind) {
        flush(i); // plain text before the opening mark (without it)
        open = kind;
        tinted = true;
        segStart = i;
        i += 1;
        continue;
      }
      i += 1;
      continue;
    }
    // inside a quote: only its own closing mark (or a newline, handled above) ends it; any other
    // quote character inside stays part of the speech
    if (ch === CLOSER[open]) {
      i += 1; // include the closing mark in the tinted run
      flush(i);
      open = null;
      tinted = false;
      segStart = i;
      continue;
    }
    i += 1;
  }
  flush(text.length);
  return { runs, state: open };
}
