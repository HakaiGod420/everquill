export interface MacroCtx {
  char: string;
  user: string;
  /** Injectable RNG for tests. */
  rng?: () => number;
}

const DICE_LIMIT = 100;

/** Rolls a dice expression like `1d20`, `2d6+3`, `d8-1`. Returns null when unparseable. */
export function rollDice(expr: string, rng: () => number = Math.random): number | null {
  const clean = expr.replace(/\s+/g, '').toLowerCase();
  if (!clean) return null;
  const re = /([+-]?)(\d*)d(\d+)|([+-]?\d+)/g;
  let total = 0;
  let consumed = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    if (m.index !== consumed) return null;
    consumed = re.lastIndex;
    if (m[3]) {
      const sign = m[1] === '-' ? -1 : 1;
      const count = Math.min(DICE_LIMIT, Math.max(1, m[2] === '' ? 1 : parseInt(m[2], 10)));
      const sides = parseInt(m[3], 10);
      if (!Number.isFinite(sides) || sides < 1 || sides > 100000) return null;
      for (let i = 0; i < count; i++) total += sign * (Math.floor(rng() * sides) + 1);
    } else if (m[4]) {
      total += parseInt(m[4], 10);
    }
  }
  return consumed === clean.length ? total : null;
}

/**
 * SillyTavern-style macro substitution: {{user}}, {{char}}, {{random:a,b}}, {{pick:a::b}},
 * {{roll:2d6+1}}, {{newline}}, {{time}}, {{date}}, {{weekday}}, {{trim}}.
 */
export function applyMacros(text: string, ctx: MacroCtx): string {
  if (!text) return text;
  const rng = ctx.rng ?? Math.random;
  let out = text;

  const wantsTrim = /\{\{\s*trim\s*\}\}/i.test(out);

  out = out.replace(/\{\{\s*(user|char)\s*\}\}/gi, (_m, k: string) =>
    k.toLowerCase() === 'user' ? ctx.user : ctx.char,
  );

  out = out.replace(/\{\{\s*(?:random|pick)\s*:\s*([^{}]*?)\s*\}\}/gi, (m, list: string) => {
    const opts = list
      .split(/::|,/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (opts.length === 0) return m;
    return opts[Math.min(opts.length - 1, Math.floor(rng() * opts.length))];
  });

  out = out.replace(/\{\{\s*roll\s*:\s*([0-9dD+\-*\s]+?)\s*\}\}/gi, (m, expr: string) => {
    const r = rollDice(expr, rng);
    return r === null ? m : String(r);
  });

  out = out.replace(/\{\{\s*newline\s*\}\}/gi, '\n');

  out = out.replace(/\{\{\s*(time|date|weekday)\s*\}\}/gi, (_m, k: string) => {
    const d = new Date();
    const kk = k.toLowerCase();
    if (kk === 'time') return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (kk === 'weekday') return d.toLocaleDateString([], { weekday: 'long' });
    return d.toLocaleDateString();
  });

  if (wantsTrim) {
    out = out.replace(/\{\{\s*trim\s*\}\}/gi, '').trim();
  }
  return out;
}
