import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { applyMacros } from './macros';
import { scanQuoteRuns, type QuoteState } from './dialogue';

let hooked = false;

function ensureHook(): void {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer nofollow');
    }
  });
}

marked.setOptions({ gfm: true, breaks: true });

function seedFrom(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Small deterministic PRNG so {{roll:…}} macros in a message keep the same value across renders. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* dialogue colouring                                                  */
/* ------------------------------------------------------------------ */

/** Tags whose text is never tinted (code, links, controls). */
const SKIP_SELECTOR = 'code,pre,a,script,style,textarea';
/** Elements that start a new block: an open quote does not carry across them. */
const BLOCK_SELECTOR = 'p,li,div,blockquote,h1,h2,h3,h4,h5,h6,td,th';

/**
 * Wraps quoted speech in <span class="rp-dialogue"> so the theme's accent colour can tint dialogue
 * while narration stays neutral. Quote state is carried across inline elements, so speech containing
 * *italic*, **bold**, `code` or links is tinted as a whole (the markdown pipeline splits those across
 * several text nodes). Runs on an inert <template>, so no scripts or images are touched.
 */
export function decorateDialogue(html: string): string {
  if (typeof document === 'undefined' || !html) return html;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);

  let state: QuoteState = null;
  let lastBlock: Element | null = null;

  for (const node of nodes) {
    const text = node.nodeValue ?? '';
    if (!text) continue;
    const parent = node.parentElement;
    const block = parent?.closest(BLOCK_SELECTOR) ?? null;
    if (block !== lastBlock) {
      // new paragraph / list item / cell: a quote never runs into the next block
      state = null;
      lastBlock = block;
    }
    if (parent?.closest(SKIP_SELECTOR)) continue;

    const { runs, state: next } = scanQuoteRuns(text, state);
    state = next;
    if (!runs.some((r) => r.tinted)) continue;

    const frag = document.createDocumentFragment();
    for (const run of runs) {
      if (run.tinted) {
        const span = document.createElement('span');
        span.className = 'rp-dialogue';
        span.textContent = run.text;
        frag.appendChild(span);
      } else {
        frag.appendChild(document.createTextNode(run.text));
      }
    }
    node.parentNode?.replaceChild(frag, node);
  }
  return tpl.innerHTML;
}

/**
 * Replaces the inner-self markup produced by the inner pass with coloured inline spans:
 *   {{inner:Name}}...{{/inner}}  →  <span class="rp-inner" data-self="Name" style="color:#…">…</span>
 *   {{mind}}...{{/mind}}         →  <span class="rp-mind">…</span>
 * Unknown names use `fallbackColor`; stray or unclosed markers are stripped. Runs before markdown so
 * the text inside the markers is still parsed as markdown.
 */
export function expandInnerMarkup(
  text: string,
  colors: Record<string, string> = {},
  fallbackColor = '#c084fc',
  names: Record<string, string> = {},
): string {
  if (!text || !/\{\{\s*\/?\s*(?:inner|mind)/i.test(text)) return text;
  const hex = (c: string | undefined) => (c && /^#[0-9a-f]{3,8}$/i.test(c.trim()) ? c.trim() : '');
  const colorMap = new Map(Object.entries(colors).map(([k, v]) => [k.trim().toLowerCase(), hex(v)] as const));
  const nameMap = new Map(Object.entries(names).map(([k, v]) => [k.trim().toLowerCase(), v.trim()] as const));
  const resolve = (raw: string): { display: string; color: string } => {
    const key = raw.trim().toLowerCase();
    // the model may write the inner self's display name, or (wrongly) its id — both resolve to the same self
    const display = nameMap.get(key) || raw.trim();
    const color = colorMap.get(display.toLowerCase()) || colorMap.get(key) || hex(fallbackColor) || '#c084fc';
    return { display: display.slice(0, 40), color };
  };
  let out = text.replace(
    /\{\{\s*inner\s*[:\|]?\s*([^{}]+?)\s*\}\}([\s\S]*?)\{\{\s*\/\s*inner\s*\}\}/gi,
    (_m, name: string, body: string) => {
      const { display, color } = resolve(String(name));
      const attr = display.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '').replace(/>/g, '');
      return `<span class="rp-inner" data-self="${attr}" style="color:${color};--inner-color:${color}">${body.trim()}</span>`;
    },
  );
  out = out.replace(/\{\{\s*mind\s*\}\}([\s\S]*?)\{\{\s*\/\s*mind\s*\}\}/gi, (_m, body: string) => `<span class="rp-mind">${body.trim()}</span>`);
  // unclosed or stray markers never reach the reader
  out = out.replace(/\{\{\s*\/?\s*(?:inner|mind)[^}]*\}\}/gi, '');
  return out;
}

/**
 * Substitutes macros, renders markdown, sanitizes HTML and tints quoted dialogue.
 * `seed` (usually the message id) makes random macros stable for the same message.
 */
export function renderMessageHtml(
  content: string,
  ctx: { char: string; user: string },
  seed?: string,
  opts?: { innerColors?: Record<string, string>; innerNames?: Record<string, string> },
): string {
  if (!content) return '';
  ensureHook();
  const text = expandInnerMarkup(
    applyMacros(content, {
      ...ctx,
      rng: seed !== undefined ? mulberry32(seedFrom(seed)) : undefined,
    }),
    opts?.innerColors,
    '#c084fc',
    opts?.innerNames,
  );
  let raw: string;
  try {
    raw = marked.parse(text, { async: false, gfm: true, breaks: true }) as string;
  } catch {
    raw = `<p>${escapeHtml(text)}</p>`;
  }
  const clean = DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } });
  return decorateDialogue(clean);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
