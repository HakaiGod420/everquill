import type { ChatMessage, PromptMessage, StatsExtConfig, TrackField, TrackKind, TrackValue } from '../types';
import { applyMacros } from './macros';

/**
 * RPG stats + Chat tracker extensions — shared engine.
 *
 * Both extensions keep a small set of named fields (the "layout": label, icon, colour, kind, range)
 * in settings.extensions.rpg / .tracker, and per-chat values in chat.rpg / chat.tracker. Values are
 * injected into the roleplay prompt as a state block so the model plays along, and can be refreshed by
 * a model call on its own connection profile (taskRoutes.rpg / taskRoutes.tracker) after every reply.
 */

export type StatsKind = 'rpg' | 'tracker';

/** Icon keys the UI maps to lucide icons (src/components/StatIcon.tsx). */
export const STAT_ICONS = [
  'heart',
  'flame',
  'sparkles',
  'shield',
  'smile',
  'frown',
  'users',
  'baby',
  'wallet',
  'coins',
  'calendar',
  'clock',
  'cloud',
  'cloud-rain',
  'sun',
  'moon',
  'map-pin',
  'shirt',
  'star',
  'sword',
  'brain',
  'eye',
  'droplet',
  'battery',
  'bed',
  'utensils',
  'activity',
  'target',
  'zap',
  'gem',
  'home',
  'key',
] as const;

/** Colour palette offered in the field editor. */
export const STAT_COLORS = [
  '#fb7185',
  '#f472b6',
  '#f97316',
  '#f59e0b',
  '#facc15',
  '#34d399',
  '#22d3ee',
  '#60a5fa',
  '#a78bfa',
  '#e879f9',
  '#c084fc',
  '#94a3b8',
] as const;

export const KIND_LABEL: Record<TrackKind, string> = {
  meter: 'Meter (0–max bar)',
  number: 'Number',
  text: 'Text',
  bool: 'Yes / No',
  time: 'Time (24-hour clock)',
};

const field = (id: string, label: string, icon: string, color: string, kind: TrackKind, value: TrackValue, extra: Partial<TrackField> = {}): TrackField => ({
  id,
  label,
  icon,
  color,
  kind,
  value,
  ...extra,
});

export const DEFAULT_RPG_FIELDS: TrackField[] = [
  field('love', 'Love', 'heart', '#fb7185', 'meter', 20, { min: 0, max: 100 }),
  field('lust', 'Lust', 'flame', '#f97316', 'meter', 10, { min: 0, max: 100 }),
  field('trust', 'Trust', 'shield', '#34d399', 'meter', 30, { min: 0, max: 100 }),
  field('affection', 'Affection', 'sparkles', '#f472b6', 'meter', 25, { min: 0, max: 100 }),
  field('mood', 'Mood', 'smile', '#a78bfa', 'text', 'calm'),
  field('relationship', 'Relationship', 'users', '#60a5fa', 'text', 'acquaintances'),
];

export const DEFAULT_TRACKER_FIELDS: TrackField[] = [
  field('time', 'Time', 'clock', '#fbbf24', 'time', '20:00'),
  field('date', 'Date', 'calendar', '#60a5fa', 'text', 'Day 1'),
  field('weather', 'Weather', 'cloud-rain', '#38bdf8', 'text', 'clear'),
  field('location', 'Location', 'map-pin', '#34d399', 'text', 'where the scene opens'),
  field('money', 'Money', 'wallet', '#facc15', 'number', 50, { min: 0, max: 999999999, unit: '$' }),
  field('pregnancy', 'Pregnancy', 'baby', '#f9a8d4', 'text', 'none'),
];

export const DEFAULT_RPG_PROMPT = `[RPG stats updater]
You keep the relationship meters of a private roleplay between {{char}} and {{user}} up to date. You receive the current values and the latest messages. Meter values are ABSOLUTE numbers (e.g. 42), not deltas — decide the new value after this exchange from what actually happened.

Meters CAN GO UP and they CAN GO DOWN — both directions matter, so judge the direction from the latest messages:
- Raise a meter for kindness, honesty, intimacy, flirting, protection, shared laughter, promises kept, comfort.
- Lower a meter for rejection, lies, cruelty, jealousy, fear, discomfort, disrespect, broken trust, boundary pushing, insults, embarrassment — a cold or hurtful message should visibly drop the relevant meters.
- Match the size of the change to the size of the moment: small talk moves 0–3 points, a normal meaningful beat 4–10, a big confession / betrayal / breakthrough 10–25. Never jump to 100 (or 0) in one exchange unless the story truly earns it.
- If the latest messages give no reason to move a meter, leave it unchanged.
- Text fields (mood, relationship status…) become a short phrase for the state after this exchange.
Return only the fields that change, using their ids.`;

export const DEFAULT_TRACKER_PROMPT = `[Chat tracker updater]
You keep the world-state tracker of a private roleplay between {{char}} and {{user}} current. You receive the current values and the latest messages. Update only the fields the latest messages actually change or specify: time of day moves naturally and is written on the 24-hour clock as "HH:MM" (e.g. 07:30, 14:05, 21:45; advance it by the minutes or hours the scene implies), the date advances when a night passes or a new day is mentioned, weather changes only when the text implies it, location follows the characters, money goes DOWN when {{user}} spends or gives money and up only when they receive it, pregnancy follows the story. Keep short factual values (e.g. "21:45", "March 14", "heavy rain", "railway station"). Never invent changes that didn't happen.`;

/**
 * Older default updater prompts (shipped in earlier builds). A saved settings file carrying one of these
 * gets the current default on load, so existing installs pick up the "meters go up AND down" rules.
 */
export const LEGACY_STATS_PROMPTS: string[] = [
  `[Chat tracker updater]
You keep the world-state tracker of a private roleplay between {{char}} and {{user}} current. You receive the current values and the latest messages. Update only the fields the latest messages actually change or specify: time of day moves naturally, the date advances when a night passes or a new day is mentioned, weather changes only when the text implies it, location follows the characters, money goes DOWN when {{user}} spends or gives money and up only when they receive it, pregnancy follows the story. Keep short factual values (e.g. "late evening", "March 14", "heavy rain", "railway station"). Never invent changes that didn't happen.`,
  `[RPG stats updater]
You keep the relationship meters of a private roleplay between {{char}} and {{user}} up to date. You receive the current values and the latest messages. Adjust the meters only by what the latest events justify: kind gestures, honesty, intimacy, rejection, lies, danger, jealousy, flirting and similar moments move the numbers; ordinary small talk barely does. Text fields (mood, relationship status…) get a short phrase that describes the current state. Never invent a big jump from a small hint; change values in sensible steps (usually 0–10 points per exchange).`,
  `[Chat tracker updater]
You keep the world-state tracker of a private roleplay between {{char}} and {{user}} current. You receive the current values and the latest messages. Update only the fields the latest messages actually change or specify: time of day moves naturally, the date advances when a night passes or a new day is mentioned, weather changes only when the text implies it, location follows the characters, money goes up or down when {{user}} spends or receives money, pregnancy follows the story. Keep short factual values (e.g. "late evening", "March 14", "heavy rain", "railway station"). Never invent changes that didn't happen.`,
];

export function isLegacyStatsPrompt(prompt: string | undefined): boolean {
  const t = (prompt ?? '').trim();
  return t.length > 0 && LEGACY_STATS_PROMPTS.some((p) => p.trim() === t);
}

export const DEFAULT_RPG: StatsExtConfig = {
  enabled: false,
  auto: true,
  fields: DEFAULT_RPG_FIELDS,
  prompt: DEFAULT_RPG_PROMPT,
};

export const DEFAULT_TRACKER: StatsExtConfig = {
  enabled: false,
  auto: true,
  fields: DEFAULT_TRACKER_FIELDS,
  prompt: DEFAULT_TRACKER_PROMPT,
};

/* ------------------------------------------------------------------ */
/* values                                                              */
/* ------------------------------------------------------------------ */

const pad2 = (n: number) => String(n).padStart(2, '0');
const clock = (h: number, m: number) => (h >= 0 && h <= 23 && m >= 0 && m <= 59 ? `${pad2(h)}:${pad2(m)}` : undefined);

/** Spoken time-of-day words the updater may still answer with for a clock field. */
const CLOCK_WORDS: Record<string, string> = {
  midnight: '00:00',
  'late night': '23:30',
  night: '22:00',
  'late evening': '22:00',
  nightfall: '21:00',
  evening: '19:00',
  dusk: '19:00',
  sunset: '19:00',
  'late afternoon': '17:00',
  afternoon: '15:00',
  noon: '12:00',
  midday: '12:00',
  morning: '08:00',
  'early morning': '06:00',
  dawn: '06:00',
  sunrise: '06:00',
};

/**
 * Normalises anything clock-like into a 24-hour "HH:MM" string (or undefined when it is not a time).
 * Accepts "21:45", "9:05", "21.45", "21h45", "2145", "21", 21.5, "9:30 pm", "evening", "at 21:45".
 */
export function normalizeClock(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return undefined;
    const n = Math.abs(raw);
    if (n >= 100) {
      // 2130 → 21:30, 930 → 09:30
      return clock(Math.floor(n / 100), Math.round(n % 100));
    }
    const h = Math.floor(n);
    const m = Math.round((n - h) * 60);
    return m === 60 ? clock((h + 1) % 24, 0) : clock(h, m);
  }
  let s = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return undefined;
  // 9:30 pm / 9pm / 12 a.m.
  const ap = s.match(/^(\d{1,2})(?:[:.h ](\d{1,2}))?\s*(a\.?m\.?|p\.?m\.?)\.?$/);
  if (ap) {
    let h = Number(ap[1]);
    const m = ap[2] ? Number(ap[2]) : 0;
    if (h < 1 || h > 12) return undefined;
    const pm = ap[3].startsWith('p');
    if (pm && h !== 12) h += 12;
    if (!pm && h === 12) h = 0;
    return clock(h, m);
  }
  // "21:45", "at 21:45", "21.45", "21h45", "21:45:00"
  const hm = s.match(/(?:^|[^\d])(\d{1,2})\s*[:.h]\s*(\d{1,2})(?:\s*[:.]\s*\d{1,2})?(?:[^\d]|$)/);
  if (hm) return clock(Number(hm[1]), Number(hm[2]));
  // "2145", "930" (3–4 digits, no separator)
  const four = s.match(/(?:^|[^\d])(\d{3,4})(?:[^\d]|$)/);
  if (four) {
    const digits = four[1].padStart(4, '0');
    return clock(Number(digits.slice(0, 2)), Number(digits.slice(2)));
  }
  // bare hour: "21", "9 o'clock"
  const bare = s.match(/^(\d{1,2})(?:\s*o'?clock)?$/);
  if (bare) return clock(Number(bare[1]), 0);
  // spoken words: "late evening", "after dawn", "late night"
  const keys = Object.keys(CLOCK_WORDS).sort((a, b) => b.length - a.length);
  for (const k of keys) if (s.includes(k)) return CLOCK_WORDS[k];
  return undefined;
}

export function fieldBounds(f: TrackField): { min: number; max: number } {
  const fallbackMax = f.kind === 'meter' ? 100 : 999999999;
  const max = typeof f.max === 'number' && Number.isFinite(f.max) ? Math.max(f.max, typeof f.min === 'number' ? f.min + 1 : 1) : fallbackMax;
  const min = typeof f.min === 'number' && Number.isFinite(f.min) ? Math.min(f.min, max - 1) : 0;
  return { min, max };
}

/** Value of a field for a chat: the chat's own value or the field's default. */
export function trackValue(f: TrackField, values?: Record<string, TrackValue> | null): TrackValue {
  const v = values ? values[f.id] : undefined;
  if (v === undefined) return f.value;
  return coerceTrackValue(f, v) ?? f.value;
}

/** Turns arbitrary input into a valid value for this field (clamped numbers, short text, bool). */
export function coerceTrackValue(f: TrackField, raw: unknown): TrackValue | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (f.kind === 'bool') {
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'number') return raw !== 0;
    const s = String(raw).trim().toLowerCase();
    if (['true', 'yes', 'y', '1', 'on'].includes(s)) return true;
    if (['false', 'no', 'n', '0', 'off'].includes(s)) return false;
    return undefined;
  }
  if (f.kind === 'text') {
    const s = String(raw).trim().replace(/\s+/g, ' ');
    return s.slice(0, 160);
  }
  if (f.kind === 'time') return normalizeClock(raw);
  // meter / number — accepts "$1,200", "1 200", "12,5" and plain numbers
  let n: number;
  if (typeof raw === 'number') {
    n = raw;
  } else {
    let s = String(raw).trim().replace(/[^0-9.,+\-]/g, '');
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
    n = s === '' || s === '-' || s === '+' ? NaN : Number(s);
  }
  if (!Number.isFinite(n)) return undefined;
  const { min, max } = fieldBounds(f);
  const isInt = f.kind === 'meter' || Number.isInteger(f.value);
  const clamped = Math.max(min, Math.min(max, n));
  return isInt ? Math.round(clamped) : Math.round(clamped * 100) / 100;
}

/** Human-readable value, e.g. "35", "$50", "heavy rain", "Yes". */
export function formatTrackValue(f: TrackField, v: TrackValue): string {
  if (f.kind === 'bool') return v ? 'Yes' : 'No';
  if (f.kind === 'time') {
    const t = normalizeClock(v);
    if (t) return t;
    const s = String(v ?? '').trim();
    return s || '—';
  }
  if (f.kind === 'meter' || f.kind === 'number') {
    const n = typeof v === 'number' ? v : Number(v);
    const num = Number.isFinite(n) ? (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '')) : String(v);
    const unit = (f.unit ?? '').trim();
    if (!unit) return num;
    // currency/symbol units prefix the number ("$50"); word units get a space ("2.5 kg")
    return /^[A-Za-z°µ%]/.test(unit) && unit !== '%' ? `${num} ${unit}` : `${unit}${num}`;
  }
  const s = String(v ?? '').trim();
  return s || '—';
}

/** 0..100 fill for meters. */
export function meterFill(f: TrackField, v: TrackValue): number {
  const { min, max } = fieldBounds(f);
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || max <= min) return 0;
  return Math.max(0, Math.min(100, ((n - min) / (max - min)) * 100));
}

/* ------------------------------------------------------------------ */
/* prompt injection                                                    */
/* ------------------------------------------------------------------ */

/** Plain-language band for a meter's 0..100 fill, so the prompt states what a number means. */
export function meterBand(pct: number): string {
  if (pct <= 15) return 'very low — almost gone, and it shows';
  if (pct <= 35) return 'low — held back, guarded';
  if (pct <= 65) return 'moderate — mixed, in flux';
  if (pct <= 85) return 'high — clearly felt';
  return 'very high — overwhelming, drives choices';
}

/** The state block injected into the roleplay prompt (empty string when the extension is off). */
export function statsBlock(
  kind: StatsKind,
  cfg: StatsExtConfig | undefined,
  values: Record<string, TrackValue> | null | undefined,
  charName: string,
  userName: string,
): string {
  if (!cfg?.enabled) return '';
  const cats = cfg.fields.map((f) => {
    const v = trackValue(f, values);
    const base = `- ${f.label}: ${formatTrackValue(f, v)}`;
    if (f.kind !== 'meter') return base;
    const { min, max } = fieldBounds(f);
    const n = typeof v === 'number' ? v : Number(v);
    const pct = Number.isFinite(n) && max > min ? ((n - min) / (max - min)) * 100 : 0;
    return `${base}/${max} (${meterBand(pct)})`;
  });
  if (cats.length === 0) return '';
  if (kind === 'rpg') {
    return [
      `[RPG stats — how ${charName} feels toward ${userName} and the state of their bond right now — CANONICAL, and they MUST drive this reply]`,
      ...cats,
      'HOW THEY MUST AFFECT THE ROLEPLAY (mandatory — these are rules of the story, not decoration):',
      `- Read every value before you write. Let each one decide ${charName}'s behaviour in this reply: what ${charName} says or withholds, how close they stand, whether they trust, flirt, soften, pull back, snap or reach out. The level must be audible in the dialogue and visible in the actions.`,
      `- Low values have consequences: where a meter is 0–35, ${charName} holds back, doubts, keeps distance, refuses or fails at what that stat governs. High values (65+) make ${charName} open, eager, generous and bolder in that area — at 85+ it dominates their choices.`,
      `- Mood and Relationship are the current truth about ${charName}: match dialogue and narration to them, and never write a reaction that contradicts a high or low meter.`,
      `- When the story gives a reason for a value to move (a gift, a lie, a touch, a betrayal, a promise), show that shift in ${charName}'s next behaviour — a dropped look, a softened voice, a colder answer. The values follow the story and the story reflects the values.`,
      'These meters are internal: never mention the numbers, meters or "stats" in the story.',
    ].join('\n');
  }
  return [
    `[Tracker — current facts of this story's world]`,
    ...cats,
    'These are the true current facts of the scene (time, date, weather, place, money, condition…). Keep the story consistent with them: same time of day, weather and location unless the story plausibly moves on. Weave changes in naturally — never list or mention the tracker in the story.',
  ].join('\n');
}

/** Names in the transcript excerpt sent to the updater model. */
export interface StatsPromptInput {
  kind: StatsKind;
  cfg: StatsExtConfig;
  values: Record<string, TrackValue> | null | undefined;
  transcript: string;
  charName: string;
  userName: string;
}

const KIND_RULE: Record<TrackKind, (f: TrackField) => string> = {
  meter: (f) => `integer from ${fieldBounds(f).min} to ${fieldBounds(f).max}`,
  number: (f) => `number from ${fieldBounds(f).min} to ${fieldBounds(f).max}${f.unit ? ` (unit ${f.unit})` : ''}`,
  text: () => 'short factual text (2–6 words)',
  bool: () => 'true or false',
  time: () => '24-hour clock time "HH:MM" (00:00–23:59, e.g. 07:30, 21:45, 00:15)',
};

export function statsSpec(cfg: StatsExtConfig, values?: Record<string, TrackValue> | null): string {
  return cfg.fields
    .map((f) => `- "${f.id}" — ${f.label}: ${KIND_RULE[f.kind](f)}; current: ${JSON.stringify(trackValue(f, values))}`)
    .join('\n');
}

export function buildStatsUpdateMessages(input: StatsPromptInput): PromptMessage[] {
  const { kind, cfg, values, transcript, charName, userName } = input;
  const ctx = { char: charName, user: userName };
  const prompt = applyMacros(cfg.prompt || (kind === 'rpg' ? DEFAULT_RPG_PROMPT : DEFAULT_TRACKER_PROMPT), ctx).trim();
  const current = Object.fromEntries(cfg.fields.map((f) => [f.id, trackValue(f, values)]));
  const system = [
    prompt,
    '',
    `FIELDS (id — label: expected value; current value):`,
    statsSpec(cfg, values),
    '',
    `Reply with ONLY a JSON object like {"values": {"<field id>": <new value>, ...}} that contains only the fields whose value should change after the latest messages. Use the field ids exactly. Omit unchanged fields. No prose, no code fences.`,
  ].join('\n');
  const user = [
    `Current values: ${JSON.stringify(current)}`,
    '',
    `Latest messages:`,
    transcript.trim(),
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/**
 * Parses the updater model's answer. Accepts {"values": {...}}, a bare {...} of id → value, and
 * tolerates code fences / surrounding prose. Only known field ids are applied, values are coerced
 * and clamped; the result is the full new values map (current + changes).
 */
export function parseStatsUpdate(
  content: string,
  fields: TrackField[],
  current?: Record<string, TrackValue> | null,
): { values: Record<string, TrackValue>; changed: string[] } {
  const values: Record<string, TrackValue> = {};
  for (const f of fields) values[f.id] = trackValue(f, current);
  const changed: string[] = [];

  let text = (content ?? '').trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  let obj: unknown = null;
  try {
    obj = JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        obj = JSON.parse(text.slice(start, end + 1));
      } catch {
        obj = null;
      }
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { values, changed };

  const root = obj as Record<string, unknown>;
  const raw = (root.values && typeof root.values === 'object' && !Array.isArray(root.values) ? root.values : root) as Record<
    string,
    unknown
  >;
  for (const f of fields) {
    if (!(f.id in raw)) continue;
    const incoming = raw[f.id];
    // Numeric meters/numbers are absolute new values. Some models answer with a delta ("-8") instead:
    // for a field whose range starts at 0 a negative answer can only mean "lower it by this much", so
    // apply it relative to the current value (values can go down just as well as up).
    const zeroBased = (f.kind === 'meter' || f.kind === 'number') && fieldBounds(f).min >= 0;
    const numIn = typeof incoming === 'number' ? incoming : Number(String(incoming ?? '').trim());
    const asDelta = zeroBased && Number.isFinite(numIn) && numIn < 0;
    const base = values[f.id];
    const next = asDelta
      ? coerceTrackValue(f, (typeof base === 'number' ? base : Number(base) || 0) + numIn)
      : coerceTrackValue(f, incoming);
    if (next === undefined) continue;
    if (next !== values[f.id]) {
      values[f.id] = next;
      changed.push(f.id);
    }
  }
  return { values, changed };
}

/** The excerpt of recent chat sent to the updater (last few visible turns, trimmed). */
export function statsTranscript(messages: ChatMessage[], charName: string, userName: string, maxMessages = 8): string {
  const usable = messages.filter((m) => !m.hidden && !m.pending && m.role !== 'system' && m.content.trim());
  return usable
    .slice(-maxMessages)
    .map((m) => {
      const who = m.role === 'assistant' ? charName : userName;
      const body = m.content.trim();
      return `${who}: ${body.length > 1500 ? `${body.slice(0, 1500)}…` : body}`;
    })
    .join('\n\n');
}

/** Prompt text for the "extra instruction" of the updater — exported for tests / README parity. */
export function statsLead(kind: StatsKind): string {
  return kind === 'rpg' ? DEFAULT_RPG_PROMPT : DEFAULT_TRACKER_PROMPT;
}
