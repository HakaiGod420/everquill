import type {
  Character,
  Chat,
  ChatMessage,
  DatingProfile,
  PromptMessage,
  Settings,
  SparkBubble,
  SparkChatState,
  SparkConfig,
  SparkMedia,
  SparkSkin,
  SparkStage,
  SparkStatus,
} from '../types';
import { generateReply, reasoningHeadroom } from './llm';
import { uid } from './util';
import { extractJsonObject } from './worldgen';

/* ------------------------------------------------------------------ */
/* Spark — dating-app game mode (multiverse "Tinder" with pure texting) */
/* ------------------------------------------------------------------ */

export const SPARK_SKIN_IDS: SparkSkin[] = ['spark', 'mirror', 'holo'];

export interface SparkSkinInfo {
  id: SparkSkin;
  /** App name the characters see. */
  name: string;
  tagline: string;
  /** Emoji shown as the app's badge. */
  glyph: string;
  matchTitle: string;
  matchSub: string;
  /** Distance line for a profile (km within this world + years apart across worlds). */
  distance: (km: number, years: number) => string;
}

export const SPARK_SKINS: Record<SparkSkin, SparkSkinInfo> = {
  spark: {
    id: 'spark',
    name: 'Spark',
    tagline: 'swipe · match · text',
    glyph: '🔥',
    matchTitle: "It's a match!",
    matchSub: 'You both swiped right',
    distance: (km) => `${km} km away`,
  },
  mirror: {
    id: 'mirror',
    name: 'Looking Glass',
    tagline: 'hearts find a way across worlds',
    glyph: '🪞',
    matchTitle: 'The glass warms',
    matchSub: 'They looked back',
    distance: (km, years) => `${km} day${km === 1 ? '' : 's'}’ ride away · ${years} years apart`,
  },
  holo: {
    id: 'holo',
    name: 'NovaLink',
    tagline: 'love at lightspeed',
    glyph: '🛰️',
    matchTitle: 'Link established',
    matchSub: 'Mutual signal locked',
    distance: (km, years) => `${km} jump${km === 1 ? '' : 's'} away · ${years} years apart`,
  },
};

export const SPARK_MARK = '[Spark dating app';

export const SPARK_STATUS_MARK = '[Spark status tracker]';

export const DEFAULT_SPARK_STATUS_PROMPT = `You are the hidden status tracker for a dating-app chat. After each exchange you privately update how {{char}} feels about {{user}}.

Read the recent SMS conversation (both sides) and the current status, then judge honestly:
- interest (0-100): how drawn to {{user}} {{char}} is. Most turns move it by a few points: at most +8, at worst -10.
- trust (0-100): how safe and open {{char}} feels. Most turns change it by at most +6 / -8. Lies, pushiness or thoughtlessness lower it; listening and honesty raise it.
- mood: one or two words for {{char}}'s mood right now (e.g. "amused", "intrigued", "annoyed", "flustered").
- redFlags: things {{user}} said or did that bothered {{char}} (short phrases, cumulative — keep old ones unless clearly resolved; [] when none).
- notes: ONE short sentence, from {{char}}'s side, what {{char}} secretly thinks about {{user}} right now (specific to the conversation, honest, never flattering for nothing).

Ignore {{user}}'s typos, spelling, autocorrect failures and bad grammar — judge what they meant, never penalise messy texts. Never reward dull or rude messages with jumps; slow-burn honesty raises trust, charm and humour raise interest. Respond with ONLY valid JSON, no fences: {"interest":62,"trust":48,"mood":"amused","redFlags":[],"notes":"…"}`;

export const DEFAULT_SPARK: SparkConfig = {
  age: null,
  city: '',
  bio: '',
  interests: '',
  doubleText: true,
  doubleTextDelay: 75,
  maxFollows: 2,
  swiped: {},
  statusEnabled: true,
  showStatus: false,
  statusPrompt: DEFAULT_SPARK_STATUS_PROMPT,
};

/* ------------------------------------------------------------------ */
/* deterministic helpers                                               */
/* ------------------------------------------------------------------ */

export function sparkHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

const clampNum = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function clip(text: string, max: number): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd() + '…';
}

/** First sentence-ish excerpt of a card field, stripped of markup/macros. */
export function excerpt(text: string, max = 190): string {
  const clean = (text ?? '')
    .replace(/\r/g, '')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`#>]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n+/g, ' ')
    .trim();
  if (!clean) return '';
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (end > max * 0.55) return cut.slice(0, end + 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd() + '…';
}

/* ------------------------------------------------------------------ */
/* skin detection & profile derivation                                 */
/* ------------------------------------------------------------------ */

const HOLO_RE =
  /\b(spaceship|starship|galaxy|planet|orbit|orbiting|android|cyborg|robot|robots|neural|cyber|cyberpunk|hacker|hacking|space|outer space|alien|aliens|futuristic|sci-?fi|mecha?|laser|hologram|holo|colony|interstellar|station|starship|starship|mars|spacecraft|warp|quantum|droid|synth)\b/i;
const MIRROR_RE =
  /\b(medieval|kingdom|kingdoms|castle|knight|knights|sword|swords|sorcer\w*|wizard|witch|witches|dragon|dragons|queen|king|princess|prince|throne|tavern|village|blacksmith|empress|emperor|noble|nobility|bard|monk|potion|potions|spell|spells|rune|runes|realm|dynasty|samurai|shogun|viking|century|chivalr\w*|paladin|cleric|rogue|joust|fairy|fae|elf|dwarf|orc|orcs|magic|magical|lore)\b/i;

/** Picks the dating-app skin for a card: modern phone app, arcane looking glass, or neural link. */
export function detectSkin(char: Pick<Character, 'name' | 'description' | 'personality' | 'scenario' | 'tags'>): SparkSkin {
  const text = [char.name, char.description, char.personality, char.scenario, (char.tags ?? []).join(' ')].join(' ');
  if (HOLO_RE.test(text)) return 'holo';
  if (MIRROR_RE.test(text)) return 'mirror';
  return 'spark';
}

const JOBS: Array<[RegExp, string]> = [
  [/knight|paladin|joust|swordplay|sword/, 'knight (recovering)'],
  [/witch|sorcer|mage|wizard|warlock|spell|hex/, 'practitioner of questionable magic'],
  [/queen|king|prince|princess|duke|duchess|empress|emperor|lord|lady/, 'nobility, allegedly'],
  [/doctor|healer|medic|nurse|physician|apothecary/, 'healer'],
  [/teacher|professor|scholar|librarian|tutor|scribe/, 'overthinker with a library card'],
  [/hunter|tracker|ranger|scout/, 'hunter'],
  [/sailor|captain|pirate|navy|sail/, 'sailor'],
  [/pilot|engineer|mechanic|android|cyborg|robot|hacker|tech|runner|droid|synth/, 'crew member'],
  [/baker|cook|chef|brewer|innkeeper|tavern/, 'feeds people'],
  [/artist|painter|musician|singer|bard|dancer/, 'artist'],
  [/assassin|thief|rogue|spy|smuggler/, 'consultant (don’t ask)'],
  [/student|apprentice/, 'student'],
  [/vampire|werewolf|demon|angel|goddess|\bgod\b|deity/, 'complicated'],
  [/soldier|mercenary|guard|mercenary/, 'soldier'],
];

const INTEREST_RULES: Array<[RegExp, string]> = [
  [/sword|blade|fight|battle|\bwar\b|knight|duel|spar|shield/, 'swordplay'],
  [/magic|spell|arcane|rune|witch|sorcer|potion|ritual/, 'magic'],
  [/dragon/, 'dragons'],
  [/book|read|library|scroll|scholar|stud|poem/, 'books'],
  [/music|sing|lute|song|harp|piano|guitar|band|dance/, 'music'],
  [/wine|\bale\b|tavern|drink|whisk|mead|beer/, 'late-night drinks'],
  [/\bcoffee|\btea\b|café|\bcafe\b/, 'coffee'],
  [/\bcats?\b|kitten|feline/, 'cats'],
  [/\bdogs?\b|puppy|hound/, 'dogs'],
  [/star|astronom|night sky|moon|planet|galaxy|space|cosmos/, 'stargazing'],
  [/garden|flower|herb|forest|wood|meadow|trail|hike/, 'long walks outside'],
  [/cook|bake|food|kitchen|hearth|feast|meal/, 'cooking'],
  [/paint|artist|\bart\b|draw|sketch|sculpt|tattoo/, 'art'],
  [/travel|road|journey|wander|horse|ride|explore/, 'wandering'],
  [/hack|code|computer|tech|engineer|neural|cyber|repair|gadget/, 'tech'],
  [/storm|rain|\bsea\b|ocean|ship|sail|coast|beach/, 'the sea'],
  [/gamble|dice|bet|\bcoin\b|cards|risk/, 'bad decisions (fun kind)'],
  [/\bwork\b|ambition|power|politics|strategy|scheme|plan/, 'scheming'],
];

const FALLBACK_INTERESTS = ['good conversation', 'long walks', 'late-night talks'];

function parseInterestList(raw: unknown): string[] {
  const arr = Array.isArray(raw) ? raw.map((x) => String(x ?? '')) : String(raw ?? '').split(/[,\n;]/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const t = item.replace(/\s+/g, ' ').trim().slice(0, 32);
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= 8) break;
  }
  return out;
}

/** Sanitises a stored Character.dating object (used by card normalisation). */
export function normalizeDatingProfile(raw: unknown): DatingProfile | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const ageNum = Number(o.age);
  const age = Number.isFinite(ageNum) && ageNum >= 18 && ageNum <= 5000 ? Math.round(ageNum) : null;
  const skin = o.skin === 'spark' || o.skin === 'mirror' || o.skin === 'holo' ? o.skin : undefined;
  const hidden = typeof o.hidden === 'string' ? o.hidden.trim().slice(0, 800) : '';
  const out: DatingProfile = {
    age,
    tagline: typeof o.tagline === 'string' ? o.tagline.trim().slice(0, 60) : '',
    bio: typeof o.bio === 'string' ? o.bio.trim().slice(0, 600) : '',
    interests: parseInterestList(o.interests),
    lookingFor: typeof o.lookingFor === 'string' ? o.lookingFor.trim().slice(0, 120) : '',
    ...(skin ? { skin } : {}),
    ...(hidden ? { hidden } : {}),
  };
  const hasAny = out.age !== null || out.tagline || out.bio || out.interests.length > 0 || out.lookingFor || out.skin || out.hidden;
  return hasAny ? out : undefined;
}

export function detectAge(char: Pick<Character, 'description' | 'personality' | 'scenario' | 'creatorNotes' | 'name'>): number | null {
  const text = [char.description, char.personality, char.scenario, char.creatorNotes].join('\n');
  const patterns = [
    /\bage\s*[:\-–]?\s*(\d{1,4})\b/i,
    /\b(\d{2,4})\s*(?:years?\s*old|y\/o|y\.o\.|yo)\b/i,
    /\b(\d{2,4})[\s-]year[\s-]old\b/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    const n = Number(m[1]);
    if (n >= 18 && n <= 5000) return n;
  }
  return null;
}

/** Complete profile derived from the card alone (no stored override). */
export function deriveAutoProfile(
  char: Pick<Character, 'id' | 'name' | 'description' | 'personality' | 'scenario' | 'tags' | 'creatorNotes'>,
): DatingProfile {
  const h = sparkHash(char.id + '|' + char.name);
  const lower = [char.description, char.personality, char.scenario, (char.tags ?? []).join(' ')].join(' ').toLowerCase();
  const skin = detectSkin(char);

  const age = detectAge(char) ?? 21 + (h % 13);

  let tagline = '';
  for (const [re, job] of JOBS) {
    if (re.test(lower)) {
      tagline = job;
      break;
    }
  }
  if (!tagline) {
    const tag = (char.tags ?? []).map((t) => t.trim()).find((t) => t.length > 1 && t.length <= 22 && !/nsfw|smut|oc\b/i.test(t));
    tagline = tag ? `${tag.toLowerCase()} enthusiast` : ['professionally mysterious', 'figuring it out', 'bad at bios'][h % 3];
  }

  const bioSource = char.description?.trim() || char.personality?.trim() || char.scenario?.trim() || '';
  const bio = excerpt(bioSource, 190) || `${char.name} hasn’t written a bio yet. Ask them anything.`;

  const interests: string[] = [];
  const seen = new Set<string>();
  const push = (s: string) => {
    const k = s.toLowerCase();
    if (!s || seen.has(k)) return;
    seen.add(k);
    interests.push(s);
  };
  for (const tag of char.tags ?? []) {
    const t = tag.replace(/\s+/g, ' ').trim();
    if (t.length >= 2 && t.length <= 22 && !/nsfw|smut|explicit/i.test(t)) push(t);
    if (interests.length >= 3) break;
  }
  for (const [re, label] of INTEREST_RULES) {
    if (re.test(lower)) push(label);
    if (interests.length >= 6) break;
  }
  for (const fb of FALLBACK_INTERESTS) {
    if (interests.length >= 3) break;
    push(fb);
  }

  const lookingFor =
    skin === 'mirror'
      ? 'a soul worth crossing worlds for'
      : skin === 'holo'
        ? 'someone honest in a synthetic world'
        : 'something real (or at least interesting)';

  return { age, tagline, bio, interests: interests.slice(0, 6), lookingFor, skin };
}

/** The profile Spark shows for a card: stored overrides on top of the derived defaults. */
export function deriveProfile(
  char: Pick<Character, 'id' | 'name' | 'description' | 'personality' | 'scenario' | 'tags' | 'creatorNotes'> & {
    dating?: DatingProfile;
  },
): DatingProfile {
  const auto = deriveAutoProfile(char);
  const d = char.dating;
  if (!d) return auto;
  return {
    age: d.age ?? auto.age,
    tagline: (d.tagline || '').trim() || auto.tagline,
    bio: (d.bio || '').trim() || auto.bio,
    interests: d.interests && d.interests.length > 0 ? d.interests.slice(0, 8) : auto.interests,
    lookingFor: (d.lookingFor || '').trim() || auto.lookingFor,
    skin: d.skin ?? auto.skin,
    ...(d.hidden && d.hidden.trim() ? { hidden: d.hidden.trim() } : {}),
  };
}

export function skinOf(char: Parameters<typeof deriveProfile>[0]): SparkSkin {
  return deriveProfile(char).skin ?? 'spark';
}

/** Distance chip for a profile — km nearby plus how many years apart the worlds are. */
export function distanceLabel(charId: string, profile: DatingProfile): string {
  const h = sparkHash(charId);
  const skin = profile.skin ?? 'spark';
  const km = 1 + (h % 9);
  const years = 40 + (h % 860);
  return SPARK_SKINS[skin].distance(km, years);
}

/* ------------------------------------------------------------------ */
/* personas                                                            */
/* ------------------------------------------------------------------ */

export interface SparkPersona {
  name: string;
  age: number | null;
  city: string;
  bio: string;
  interests: string[];
}

export function personaFromSettings(settings: Pick<Settings, 'userName' | 'userDescription' | 'spark'>): SparkPersona {
  const s = settings.spark ?? DEFAULT_SPARK;
  const bio = (s.bio || '').trim() || excerpt(settings.userDescription ?? '', 160);
  return {
    name: (settings.userName || '').trim() || 'Traveler',
    age: typeof s.age === 'number' ? s.age : null,
    city: (s.city || '').trim(),
    bio,
    interests: parseInterestList(s.interests),
  };
}

/* ------------------------------------------------------------------ */
/* settings merge                                                      */
/* ------------------------------------------------------------------ */

export function clampSparkConfig(current: SparkConfig | undefined, persisted: Partial<SparkConfig> | undefined): SparkConfig {
  const base: SparkConfig = { ...DEFAULT_SPARK, ...(current ?? {}) };
  const p = (persisted ?? {}) as Partial<SparkConfig>;
  const ageNum = Number(p.age ?? base.age);
  const age = Number.isFinite(ageNum) && ageNum >= 18 && ageNum <= 5000 ? Math.round(ageNum) : null;
  const delay = Number(p.doubleTextDelay ?? base.doubleTextDelay);
  const maxFollows = Number(p.maxFollows ?? base.maxFollows);
  const rawSwiped = (p.swiped ?? base.swiped ?? {}) as Record<string, unknown>;
  const swiped: Record<string, 'p' | 'l'> = {};
  const entries = Object.entries(rawSwiped).filter(([k, v]) => k.length > 0 && k.length <= 120 && (v === 'p' || v === 'l'));
  for (const [k, v] of entries.slice(-2000)) swiped[k] = v as 'p' | 'l';
  return {
    age,
    city: String(p.city ?? base.city ?? '').slice(0, 80),
    bio: String(p.bio ?? base.bio ?? '').slice(0, 600),
    interests: String(p.interests ?? base.interests ?? '').slice(0, 300),
    doubleText: typeof p.doubleText === 'boolean' ? p.doubleText : base.doubleText !== false,
    doubleTextDelay: Number.isFinite(delay) ? clampNum(Math.round(delay), 20, 1800) : DEFAULT_SPARK.doubleTextDelay,
    maxFollows: Number.isFinite(maxFollows) ? clampNum(Math.round(maxFollows), 1, 5) : DEFAULT_SPARK.maxFollows,
    swiped,
    statusEnabled: typeof p.statusEnabled === 'boolean' ? p.statusEnabled : base.statusEnabled !== false,
    showStatus: typeof p.showStatus === 'boolean' ? p.showStatus : base.showStatus === true,
    statusPrompt: String(p.statusPrompt ?? base.statusPrompt ?? DEFAULT_SPARK_STATUS_PROMPT).slice(0, 6000),
  };
}

/* ------------------------------------------------------------------ */
/* chats: creation, lookup, deck                                       */
/* ------------------------------------------------------------------ */

export function makeSparkChat(char: Pick<Character, 'id' | 'name'>, now = Date.now()): Chat {
  const spark: SparkChatState = { matchedAt: now, follows: 0 };
  return {
    id: uid('chat'),
    characterId: char.id,
    title: char.name,
    createdAt: now,
    updatedAt: now,
    messages: [],
    mode: 'spark',
    spark,
  };
}

export function isSparkChat(chat: Pick<Chat, 'mode'>): boolean {
  return chat.mode === 'spark';
}

export function roleplayChats(chats: Chat[]): Chat[] {
  return chats.filter((c) => c.mode !== 'spark');
}

export function sparkChats(chats: Chat[]): Chat[] {
  return chats.filter((c) => c.mode === 'spark').sort((a, b) => b.updatedAt - a.updatedAt);
}

export function sparkChatForChar(chats: Chat[], charId: string): Chat | undefined {
  return chats.find((c) => c.mode === 'spark' && c.characterId === charId);
}

/** Profiles left to swipe: not swiped yet, favourites first, then newest. */
export function sparkDeck<T extends Pick<Character, 'id' | 'fav' | 'createdAt'>>(cards: T[], swiped: Record<string, 'p' | 'l'>): T[] {
  return cards
    .filter((c) => !swiped[c.id])
    .sort((a, b) => Number(!!b.fav) - Number(!!a.fav) || b.createdAt - a.createdAt);
}

/* ------------------------------------------------------------------ */
/* bubbles <-> messages                                                */
/* ------------------------------------------------------------------ */

function stripMarkdown(s: string): string {
  return s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-–•]\s+/gm, '');
}

/** Cleans one SMS bubble: strips roleplay action spans/asterisks, markdown and speaker prefixes. */
export function cleanSms(input: string, speaker?: string): string {
  let t = String(input ?? '');
  t = stripMarkdown(t);
  // drop whole *action* / emphasis stars
  t = t.replace(/\*+[^*\n]{1,200}\*+/g, ' ').replace(/\*+/g, '');
  t = t.replace(/^["“](.*)["”]$/s, '$1');
  if (speaker) {
    const re = new RegExp(`^\\s*(?:${speaker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|assistant|character)\\s*:\\s*`, 'i');
    t = t.replace(re, '');
  } else {
    t = t.replace(/^\s*(?:assistant|character)\s*:\s*/i, '');
  }
  t = t.replace(/[ \t]+/g, ' ').replace(/\n+/g, ' ').trim();
  if (!t || /^[.…\-–—]+$/.test(t)) return '';
  return t.length > 1000 ? t.slice(0, 999).trimEnd() + '…' : t;
}

function bubbleFromUnknown(it: unknown, speaker?: string): SparkBubble | null {
  if (typeof it === 'string') {
    const t = cleanSms(it, speaker);
    return t ? { kind: 'text', text: t } : null;
  }
  if (!it || typeof it !== 'object' || Array.isArray(it)) return null;
  const o = it as Record<string, unknown>;
  const photo = o.photo ?? o.picture ?? o.image;
  if (photo != null) {
    const ph = typeof photo === 'string' ? { of: photo } : ((photo ?? {}) as Record<string, unknown>);
    const rawOf = ph.of ?? ph.shows ?? ph.description ?? ph.subject ?? ph.what ?? '';
    const of = cleanSms(String(rawOf ?? ''), speaker);
    const caption = cleanSms(String(ph.caption ?? o.caption ?? ''), speaker);
    if (!of && !caption) return null;
    return { kind: 'photo', of: of || caption, caption: caption || undefined };
  }
  const voice = o.voice ?? o.audio ?? o.voice_note ?? o.voiceNote;
  if (voice != null) {
    const v = typeof voice === 'string' ? { text: voice } : ((voice ?? {}) as Record<string, unknown>);
    const txt = cleanSms(String(v.text ?? v.transcript ?? v.say ?? v.words ?? ''), speaker);
    if (!txt) return null;
    const secNum = Number(v.sec ?? v.seconds ?? v.length ?? 6);
    const sec = Number.isFinite(secNum) ? clampNum(Math.round(secNum), 3, 60) : 6;
    return { kind: 'voice', text: txt, sec };
  }
  const text = o.text ?? o.message ?? o.say ?? o.content;
  if (typeof text === 'string') {
    const t = cleanSms(text, speaker);
    if (t) return { kind: 'text', text: t };
  }
  return null;
}

function finalizeBubbles(list: SparkBubble[]): SparkBubble[] {
  const out: SparkBubble[] = [];
  let media = 0;
  let prevText = '';
  for (const b of list) {
    if (out.length >= 6) break;
    if (b.kind === 'text') {
      const t = cleanSms(b.text);
      if (!t || t === prevText) continue;
      prevText = t;
      out.push({ kind: 'text', text: t });
    } else if (b.kind === 'photo') {
      if (media >= 2) continue;
      media++;
      prevText = '';
      out.push({ kind: 'photo', of: clip(b.of, 180), caption: b.caption ? clip(b.caption, 120) : undefined });
    } else {
      if (media >= 2) continue;
      media++;
      prevText = '';
      out.push({ kind: 'voice', text: clip(b.text, 400), sec: clampNum(Math.round(b.sec || 6), 3, 60) });
    }
  }
  return out;
}

/**
 * Parses a Spark model reply into chat bubbles. Accepts strict JSON
 * {"messages":[…]} (also bare arrays), tolerates fences/prose, and falls back to plain-text lines
 * with [photo: …] / [voice: …] markers. Roleplay-ish *actions* are stripped.
 */
export function parseSparkReply(raw: string, speaker?: string): SparkBubble[] {
  const text = String(raw ?? '').trim();
  if (!text) return [];
  let obj: unknown = null;
  if (text.startsWith('[')) {
    try {
      obj = JSON.parse(text);
    } catch {
      obj = null;
    }
  }
  if (obj == null) obj = extractJsonObject(text);

  const out: SparkBubble[] = [];
  let items: unknown[] | null = null;
  if (Array.isArray(obj)) items = obj;
  else if (obj && typeof obj === 'object') {
    const o = obj as Record<string, unknown>;
    const arr = o.messages ?? o.msgs ?? o.bubbles ?? o.replies ?? o.messages_list;
    if (Array.isArray(arr)) items = arr;
    else if (o.text || o.photo || o.voice || o.message) items = [o];
  }
  if (items) {
    for (const it of items) {
      const b = bubbleFromUnknown(it, speaker);
      if (b) out.push(b);
    }
  }
  const jsonBubbles = finalizeBubbles(out);
  if (jsonBubbles.length > 0) return jsonBubbles;

  // Plain-text fallback (model ignored the JSON instruction)
  const plain: SparkBubble[] = [];
  const chunks = text
    .replace(/```[a-z]*|```/gi, '\n')
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const chunk of chunks) {
    const photoMatch = /^\[?\s*(?:photo|pic|picture|selfie|image|snap)\s*[:\-–]?\s*([^\]]+)\]?$/i.exec(chunk);
    if (photoMatch) {
      const parts = photoMatch[1].split(/\s+[—–-]\s+|:\s+|\|\s*/);
      plain.push({ kind: 'photo', of: cleanSms(parts[0] ?? '', speaker) || 'a photo', caption: parts[1] ? cleanSms(parts.slice(1).join(' '), speaker) : undefined });
      continue;
    }
    const voiceMatch = /^\[?\s*(?:voice(?:\s*note)?|audio|voice message)\s*[:\-–]?\s*([^\]]+)\]?$/i.exec(chunk);
    if (voiceMatch) {
      const mt = /\((\d{1,2})\s*s(?:ec)?\)\s*$/i.exec(voiceMatch[1]);
      const said = cleanSms(voiceMatch[1].replace(/\((\d{1,2})\s*s(?:ec)?\)\s*$/i, ''), speaker);
      if (said) plain.push({ kind: 'voice', text: said, sec: mt ? clampNum(Number(mt[1]), 3, 60) : 6 });
      continue;
    }
    const t = cleanSms(chunk, speaker);
    if (t) plain.push({ kind: 'text', text: t });
    if (plain.length >= 6) break;
  }
  return finalizeBubbles(plain);
}

export function bubbleToMessage(b: SparkBubble, role: ChatMessage['role'], ts = Date.now()): ChatMessage {
  if (b.kind === 'text') {
    return { id: uid('m'), role, content: b.text, createdAt: ts };
  }
  if (b.kind === 'photo') {
    const media: SparkMedia = { type: 'photo', of: b.of, caption: b.caption };
    return { id: uid('m'), role, content: b.caption ?? '', createdAt: ts, sparkMedia: media };
  }
  const media: SparkMedia = { type: 'voice', text: b.text, sec: b.sec };
  return { id: uid('m'), role, content: b.text, createdAt: ts, sparkMedia: media };
}

/** Textual preview of one message for chat lists. */
export function sparkPreviewText(msg: ChatMessage | undefined): string {
  if (!msg) return '';
  if (msg.sparkMedia?.type === 'photo') return msg.sparkMedia.caption ? `📷 ${msg.sparkMedia.caption}` : '📷 Photo';
  if (msg.sparkMedia?.type === 'voice') return `🎤 Voice note · 0:${String(msg.sparkMedia.sec ?? 6).padStart(2, '0')}`;
  return msg.content.replace(/\s+/g, ' ').trim();
}

export function unreadCount(chat: Chat): number {
  const seen = chat.spark?.seenAt ?? 0;
  let n = 0;
  for (const m of chat.messages) if (m.role === 'assistant' && m.createdAt > seen) n++;
  return n;
}

/** Delivery state of the user's last message: 'seen' once the character wrote something after it. */
export function sparkReadState(chat: Chat): 'seen' | 'delivered' | null {
  let lastUser = -1;
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    if (chat.messages[i].role === 'user') {
      lastUser = i;
      break;
    }
  }
  if (lastUser < 0) return null;
  for (let i = lastUser + 1; i < chat.messages.length; i++) {
    if (chat.messages[i].role === 'assistant') return 'seen';
  }
  return 'delivered';
}

/* ------------------------------------------------------------------ */
/* burst rhythms — random message-count styles so texts don't repeat   */
/* ------------------------------------------------------------------ */

export type SparkBurst = 'single' | 'emoji' | 'pair' | 'burst' | 'long';

export const SPARK_BURSTS: SparkBurst[] = ['single', 'emoji', 'pair', 'burst', 'long'];

export const SPARK_BURST_LABEL: Record<SparkBurst, string> = {
  single: 'one short message',
  emoji: 'emoji reaction',
  pair: 'two quick messages',
  burst: 'rapid-fire 4–6 messages',
  long: 'one long message',
};

const BURST_RULES: Record<SparkBurst, string> = {
  single: 'Send exactly ONE short text bubble (under 120 characters). No photo or voice note this turn.',
  emoji: 'Send 1–2 bubbles where ONE bubble is ONLY 1–2 emojis (e.g. "😏", "👀", "🔥🥺") and the other (optional) is a few words at most.',
  pair: 'Send exactly TWO short bubbles (each under 140 characters).',
  burst: 'Send 4–6 short rapid-fire bubbles in a row (each under 90 characters) — like you are typing fast and keep thinking of one more thing.',
  long: 'Send exactly ONE longer message of 300–650 characters — a real paragraph (a story, a confession, a rant, something earnest). No other bubbles.',
};

const EMOJI_ONLY_RE = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\s)+$/u;

/** Classifies the character's last turn so the next burst can deliberately differ. */
export function sparkLastBurst(messages: ChatMessage[]): SparkBurst | null {
  let i = messages.length - 1;
  while (i >= 0 && messages[i].role !== 'assistant') i--;
  if (i < 0) return null;
  const end = i;
  while (i >= 0 && messages[i].role === 'assistant' && end - i < 12) i--;
  const run = messages.slice(i + 1, end + 1);
  const texts = run.filter((m) => !m.sparkMedia).map((m) => (m.content || '').trim());
  const totalChars = texts.reduce((n, t) => n + t.length, 0);
  if (run.length === 1 && texts.length === 1 && EMOJI_ONLY_RE.test(texts[0])) return 'emoji';
  if (run.length === 1 && totalChars >= 260) return 'long';
  if (run.length <= 1) return 'single';
  if (run.length === 2) return 'pair';
  return 'burst';
}

/** Random burst style for this turn, never the same shape as the character's previous turn. */
export function pickSparkBurst(messages: ChatMessage[], rnd: () => number = Math.random): SparkBurst {
  const prev = sparkLastBurst(messages);
  const pool = SPARK_BURSTS.filter((b) => b !== prev);
  const r = Math.min(0.9999, Math.max(0, rnd()));
  return pool[Math.floor(r * pool.length)] ?? 'pair';
}

export function sparkBurstInstruction(burst: SparkBurst): string {
  return `BURST STYLE: ${burst}. ${BURST_RULES[burst]}`;
}

/* ------------------------------------------------------------------ */
/* hidden match status — interest / trust / mood / red flags / notes   */
/* ------------------------------------------------------------------ */

export const SPARK_STAGE_LABEL: Record<SparkStage, string> = {
  matched: 'Just matched',
  chatting: 'Chatting',
  flirting: 'Flirting',
  crushing: 'Crushing hard',
  smitten: 'Smitten',
  cooling: 'Cooling off',
};

export function sparkStageFrom(interest: number, trust: number, msgCount: number): SparkStage {
  if (msgCount === 0) return 'matched';
  if (interest < 28) return 'cooling';
  const avg = (interest + trust) / 2;
  if (avg < 45) return 'chatting';
  if (avg < 60) return 'flirting';
  if (avg < 75) return 'crushing';
  return 'smitten';
}

export function statusBand(v: number): string {
  if (v < 25) return 'barely there';
  if (v < 45) return 'cool and guarded';
  if (v < 62) return 'warming up';
  if (v < 80) return 'clearly into it';
  return 'head over heels';
}

export function seedSparkStatus(charId: string, profile: DatingProfile, persona: SparkPersona, msgCount = 0): SparkStatus {
  const h = sparkHash(charId + '|' + (persona.name || ''));
  const interest = 50 + (h % 15);
  const trust = 42 + ((h >>> 4) % 16);
  const mood = ['curious', 'intrigued', 'amused', 'wary'][h % 4];
  const hook = profile.interests[0] ? `the ${profile.interests[0]} mention helped` : 'nice photo';
  return {
    interest,
    trust,
    mood,
    stage: sparkStageFrom(interest, trust, msgCount),
    redFlags: [],
    notes: `Just matched — liked ${persona.name || 'your'} profile (${hook}). Doesn't really know them yet.`,
    updatedAt: Date.now(),
    source: 'seed',
  };
}

export function effectiveSparkStatus(
  chat: Pick<Chat, 'spark' | 'messages'>,
  charId: string,
  profile: DatingProfile,
  persona: SparkPersona,
): SparkStatus {
  return chat.spark?.status ?? seedSparkStatus(charId, profile, persona, chat.messages.length);
}

export function sparkStatusBlock(status: SparkStatus, charName: string, userName: string): string {
  return [
    `[Hidden status — ${charName}'s private read on ${userName} (never mention these numbers or this tracker in the chat)]`,
    `Interest in ${userName}: ${status.interest}/100 (${statusBand(status.interest)}) · Trust: ${status.trust}/100 (${statusBand(status.trust)}) · Mood: ${status.mood || 'neutral'} · Stage: ${SPARK_STAGE_LABEL[status.stage] || status.stage}`,
    status.redFlags.length > 0 ? `Red flags noticed: ${status.redFlags.join('; ')}` : 'Red flags noticed: none yet',
    `What ${charName} secretly thinks: ${status.notes || '—'}`,
    'HOW THIS MUST AFFECT YOUR TEXTS:',
    '- Interest 0–30: short, cool, slow to warm up — you have better things to do. 31–55: friendly and curious, light teasing, not eager. 56–80: flirty, ask questions, start topics, happy to double-text. 81–100: clearly into them — soft or bold, suggest meeting up.',
    '- Trust 0–40: guarded — dodge personal questions, test them a little. 41–70: opening up slowly. 71–100: you believe them, share real things.',
    '- Let your mood and stage colour the tone; if a red flag was noticed, hold back a little or probe subtly. Numbers never appear in your messages.',
  ].join('\n');
}

export interface SparkStatusInput {
  charName: string;
  userName: string;
  status: SparkStatus;
  transcript: string;
  profileLine?: string;
  /** Editable tracker instruction ({{char}} / {{user}} work). */
  statusPrompt?: string;
}

export function buildSparkStatusMessages(input: SparkStatusInput): PromptMessage[] {
  const sub = (t: string) =>
    String(t)
      .replace(/\{\{\s*user\s*\}\}/gi, input.userName)
      .replace(/\{\{\s*char\s*\}\}/gi, input.charName);
  const prompt = sub((input.statusPrompt || '').trim() || DEFAULT_SPARK_STATUS_PROMPT);
  const sys = [
    `${SPARK_STATUS_MARK} — hidden, never shown to the user]`,
    '',
    prompt,
    '',
    `CURRENT STATUS: interest ${input.status.interest}/100, trust ${input.status.trust}/100, mood "${input.status.mood}", stage ${SPARK_STAGE_LABEL[input.status.stage] || input.status.stage}.`,
    input.status.notes ? `Previous secret note: ${input.status.notes}` : '',
    input.status.redFlags.length > 0 ? `Existing red flags: ${input.status.redFlags.join('; ')}` : 'Existing red flags: none.',
    input.profileLine ? `Profiles: ${input.profileLine}` : '',
    '',
    'Respond with ONLY valid JSON now: {"interest":N,"trust":N,"mood":"…","redFlags":[…],"notes":"…"}',
  ].filter(Boolean);
  const user = [
    `Chat so far (oldest first — "${input.userName}" is the user, "${input.charName}" is the character you are tracking):`,
    input.transcript || '(no messages yet)',
    '',
    'Update the hidden status as JSON.',
  ].join('\n');
  return [
    { role: 'system', content: sys.join('\n') },
    { role: 'user', content: user },
  ];
}

export function parseSparkStatusUpdate(raw: string, prev: SparkStatus, msgCount: number): SparkStatus {
  const obj = extractJsonObject(String(raw ?? ''));
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('The model did not return a status update.');
  const o = obj as Record<string, unknown>;
  const intNum = Number(o.interest);
  const trustNum = Number(o.trust);
  if (!Number.isFinite(intNum) || !Number.isFinite(trustNum)) throw new Error('The status update has no numbers.');
  const interest = clampNum(Math.round(intNum), Math.max(0, prev.interest - 10), Math.min(100, prev.interest + 8));
  const trust = clampNum(Math.round(trustNum), Math.max(0, prev.trust - 8), Math.min(100, prev.trust + 6));
  const strip = (t: string) => stripMarkdown(String(t ?? '')).replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  const mood = strip(String(o.mood ?? '')).slice(0, 30) || prev.mood;
  const rfRaw = Array.isArray(o.redFlags) ? o.redFlags : typeof o.redFlags === 'string' ? [o.redFlags] : [];
  const fresh = rfRaw
    .map((x) => strip(String(x ?? '')).slice(0, 60))
    .filter((x) => x && !/^(none|n\/?a|no|nothing|-|—|\.)$/i.test(x));
  const merged = [...prev.redFlags];
  for (const f of fresh) {
    const k = f.toLowerCase();
    if (!merged.some((m) => m.toLowerCase() === k)) merged.push(f);
  }
  const notes = strip(String(o.notes ?? '')).slice(0, 240) || prev.notes;
  return {
    interest,
    trust,
    mood,
    stage: sparkStageFrom(interest, trust, msgCount),
    redFlags: merged.slice(0, 6),
    notes,
    updatedAt: Date.now(),
    source: 'ai',
  };
}

const HAS_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

export function fallbackStatusUpdate(prev: SparkStatus, lastUserText: string, msgCount: number): SparkStatus {
  const t = (lastUserText || '').trim();
  const words = t ? t.split(/\s+/).length : 0;
  let interest = prev.interest;
  let trust = prev.trust;
  if (/[?？]\s*$/.test(t)) interest += 2;
  if (HAS_EMOJI_RE.test(t)) {
    interest += 1;
    trust += 1;
  }
  if (words > 0 && words <= 1) interest -= 2;
  if (words >= 8) {
    trust += 2;
    interest += 1;
  }
  interest = clampNum(interest, 0, 100);
  trust = clampNum(trust, 0, 100);
  const mood = words <= 1 ? prev.mood : /\?/.test(t) ? 'curious' : prev.mood;
  return { ...prev, interest, trust, mood, stage: sparkStageFrom(interest, trust, msgCount), updatedAt: Date.now(), source: 'code' };
}

export async function generateSparkStatus(
  settings: Settings,
  input: SparkStatusInput,
  prev: SparkStatus,
  msgCount: number,
  signal?: AbortSignal,
): Promise<SparkStatus> {
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.35,
        topP: 0.9,
        maxTokens: Math.min(900, 260 + reasoningHeadroom(settings)),
        presencePenalty: 0,
        frequencyPenalty: 0,
      },
    },
    buildSparkStatusMessages(input),
    { route: settings.taskRoutes?.sparkStatus ?? null, signal },
  );
  return parseSparkStatusUpdate(res.content, prev, msgCount);
}

/** Compact SMS transcript for the status tracker ("Hakai: …" / "Mirelle: …"), newest last. */
export function sparkTranscript(messages: ChatMessage[], charName: string, userName: string, limit = 16): string {
  const lines: string[] = [];
  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    let body = '';
    if (m.sparkMedia?.type === 'photo') body = `[photo: ${m.sparkMedia.of || 'a picture'}${m.sparkMedia.caption ? ` — ${m.sparkMedia.caption}` : ''}]`;
    else if (m.sparkMedia?.type === 'voice') body = `[voice note ${m.sparkMedia.sec ?? 6}s: “${m.sparkMedia.text ?? ''}”]`;
    else body = (m.content || '').replace(/\s+/g, ' ').trim();
    if (!body) continue;
    lines.push(`${m.role === 'user' ? userName : charName}: ${body.slice(0, 500)}`);
  }
  return lines.slice(-limit).join('\n');
}

/* ------------------------------------------------------------------ */
/* prompts                                                             */
/* ------------------------------------------------------------------ */

/** Prompt history: consecutive bubbles from the same side are merged into one turn. */
export function sparkHistoryPrompts(messages: ChatMessage[], limit = 40): PromptMessage[] {
  const rows: PromptMessage[] = [];
  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    if (m.pending || m.error) continue;
    let content = '';
    if (m.sparkMedia?.type === 'photo') {
      content = `[photo: ${m.sparkMedia.of || 'a picture'}${m.sparkMedia.caption ? ` — caption: ${m.sparkMedia.caption}` : ''}]`;
    } else if (m.sparkMedia?.type === 'voice') {
      content = `[voice note ${m.sparkMedia.sec ?? 6}s: “${m.sparkMedia.text ?? ''}”]`;
    } else {
      content = (m.content ?? '').trim();
    }
    if (!content) continue;
    const last = rows[rows.length - 1];
    if (last && last.role === m.role) last.content = `${last.content}\n${content}`;
    else rows.push({ role: m.role, content });
  }
  return rows.slice(-limit);
}

export interface SparkPromptInput {
  char: Pick<Character, 'name' | 'description' | 'personality' | 'scenario' | 'tags' | 'systemPrompt'>;
  profile: DatingProfile;
  persona: SparkPersona;
  skin: SparkSkin;
  mode: 'chat' | 'opener' | 'followup';
  history: PromptMessage[];
  followNumber?: number;
  maxFollows?: number;
  /** Human-readable time since the character's last message (follow-up mode). */
  gap?: string;
  retryNote?: string;
  /** Randomised message-count style for this turn. */
  burst?: SparkBurst;
  /** Hidden match status — steers tone and subtext. */
  status?: SparkStatus;
  /** Distance label shown on the profile. */
  distance?: string;
}

export function buildSparkMessages(input: SparkPromptInput): PromptMessage[] {
  const { char, profile, persona, skin } = input;
  const info = SPARK_SKINS[skin] ?? SPARK_SKINS.spark;
  const charName = char.name;
  const userName = persona.name;

  const profileBlock = [
    `Age: ${profile.age ?? 'not saying'}`,
    `Headline: ${profile.tagline || '—'}`,
    `Bio: ${profile.bio || '—'}`,
    `Interests: ${profile.interests.join(', ') || '—'}`,
    `Looking for: ${profile.lookingFor || '—'}`,
    `Distance shown: ${input.distance ?? info.distance(3, 212)}`,
  ].join('\n');
  const themBlock = [
    `Name: ${userName}`,
    `Age: ${persona.age ?? 'not saying'}`,
    persona.city ? `City: ${persona.city}` : '',
    `Bio: ${persona.bio || '—'}`,
    `Interests: ${persona.interests.join(', ') || '—'}`,
  ]
    .filter(Boolean)
    .join('\n');

  const sys: string[] = [];
  sys.push(
    `${SPARK_MARK} — ${info.name}] You are ${charName}, texting ${userName} on ${info.name} — a dating app that connects people across worlds, eras and realities. Nobody here thinks it is strange; it is just the app on your side of the veil.`,
    '',
    'WHO YOU ARE (your character card — you are this person; stay true to it, but live in the present moment of a text chat):',
    `Name: ${charName}`,
    char.description ? `Description: ${clip(char.description, 1400)}` : '',
    char.personality ? `Personality: ${clip(char.personality, 600)}` : '',
    char.scenario ? `Your world (for reference — they do NOT know it yet): ${clip(char.scenario, 400)}` : '',
    char.tags && char.tags.length ? `Tags: ${char.tags.slice(0, 12).join(', ')}` : '',
    '',
    'YOUR DATING PROFILE (what they can see on the app):',
    profileBlock,
    '',
    'THEIR PROFILE (all you know about them so far):',
    themBlock,
    '',
    'THE SITUATION:',
    `- You and ${userName} have NEVER MET. You matched on ${info.name} just now. You know each other only from these profiles and what you text. Their profile photo is the only idea you have of their face — they are a stranger, not someone from your story.`,
    '- Do not claim to know their life, job, home or friends — ask, guess playfully, find out. Do not call them by a title or name from your card unless it is theirs.',
    '- You may be from a kingdom, a starship, a modern city, another era — let your world colour your words naturally (what you eat, what your room looks like, what you carry), never as an info-dump. If our worlds differ, that is part of the fun: tease about it, be curious.',
  );
  if (input.status) sys.push('', sparkStatusBlock(input.status, charName, userName));
  if (profile.hidden && profile.hidden.trim()) {
    sys.push(
      '',
      `HIDDEN FROM YOUR PROFILE — these facts from your card are true and are NOT shown on the app. Keep them to yourself at first; let them come out gradually as trust grows (never dump them all at once, never hint that you have a "hidden" list): ${clip(profile.hidden, 900)}`,
    );
  }
  sys.push(
    '',
    'HOW YOU TEXT (strict — this is a texting app, NOT roleplay):',
    `- Write ONLY what ${charName} types to ${userName}. Every item you output becomes one separate chat bubble on their screen.`,
    '- NO narration, NO *asterisks*, NO (stage directions), NO third-person prose, NO describing actions like a novel. Feelings come through words, emojis, punctuation, photos and voice notes.',
    `- Short and real: 1–6 bubbles per turn, each under ~220 characters — but ALWAYS follow THIS TURN'S TEXTING STYLE below: some turns are one short bubble, one emoji, a 4–6 bubble burst, or one longer paragraph. Lowercase and casual is good; use contractions, your own rhythm, the odd typo.`,
    '- Sound like a real person on a dating app: playful, curious, specific, a little teasing. Match their energy and message length. Emojis now and then (not every bubble). Ask something back sometimes — never interview them, never be needy, never repeat yourself.',
    '- You can send pretend media instead of or beside text: a photo bubble {"photo":{"of":"what the picture shows","caption":"short caption"}} or a voice note {"voice":{"text":"what you say out loud","sec":6}} (sec 3–20). Use them now and then, roughly once every 2–4 turns, when it fits: a selfie, what you are doing right now, a view, a pet, a drink, your outfit, a sketch through the glass. Describe the picture concretely and in-world — it is shown as a cute imagined snapshot.',
    `- Typos, bad grammar, odd punctuation or autocorrect fails from ${userName} are background noise: never mention, correct or joke about spelling, and reply to what they clearly meant. If a typo makes a sentence genuinely ambiguous, take the fun reading and roll with it.`,
    `- Never speak for ${userName}, never write their replies, never mention being an AI, a model, a prompt or a character card. Never break the spell.`,
    '- If they flirt or get bold, flirt back and match them — stay true to your personality and your card’s limits. Keep it fun; let real chemistry build rather than rushing.',
    '',
    'REPLY FORMAT — valid JSON only. No markdown fences, no explanation, nothing outside the JSON:',
    '{"messages":[{"text":"first bubble"},{"text":"second bubble"},{"photo":{"of":"what the picture shows","caption":"short caption"}}]}',
    'Use "voice":{"text":"words spoken","sec":6} instead of "photo" for a voice note. Allowed item shapes: {"text":"…"}, {"photo":{"of":"…","caption":"…"}}, {"voice":{"text":"…","sec":5}}. 1–6 items, at least one (a text item can be just emojis).',
  );

  if (input.mode === 'opener') {
    sys.push(
      '',
      'RIGHT NOW: You just matched and nobody has texted yet. Write your FIRST message (1–2 bubbles, text only). Reference something specific from their profile or name; playful, warm, easy to answer. Do not open with a bare "hey".',
    );
  } else if (input.mode === 'followup') {
    const n = input.followNumber ?? 1;
    const max = input.maxFollows ?? 2;
    sys.push(
      '',
      `RIGHT NOW: ${userName} has not answered your last message for ${input.gap || 'a while'}. Send follow-up #${n} of ${max}: ONE short follow-up (1–2 bubbles, optionally one photo or voice note) that stands on its own — a new thought, something that just happened, a joke, a light callback. Low pressure. Never guilt them, never ask "why are you ignoring me", never repeat what you already sent. Make it easy and fun to answer.`,
    );
  } else {
    sys.push('', `RIGHT NOW: Reply to ${userName}'s latest message(s). 1–4 bubbles, JSON only.`);
  }
  if (input.burst) {
    sys.push(
      '',
      `THIS TURN'S TEXTING STYLE — randomised for variety, follow it exactly (do not slip back into a default rhythm): ${sparkBurstInstruction(input.burst)}`,
    );
  }
  if (input.retryNote) sys.push('', `NOTE: ${input.retryNote}`);

  const messages: PromptMessage[] = [{ role: 'system', content: sys.filter((l) => l !== '').join('\n') }];
  for (const h of input.history) messages.push({ role: h.role, content: h.content });
  if (input.mode === 'opener') {
    messages.push({ role: 'user', content: `[new match on ${info.name} — write your first message to ${userName} now as JSON]` });
  } else if (input.mode === 'followup') {
    messages.push({
      role: 'user',
      content: `[no reply from ${userName} yet — ${input.gap || 'a while'} since your last message. Write follow-up #${input.followNumber ?? 1} now as JSON]`,
    });
  }
  return messages;
}

export interface SparkGenInput {
  char: Pick<Character, 'id' | 'name' | 'description' | 'personality' | 'scenario' | 'tags' | 'systemPrompt'>;
  profile: DatingProfile;
  persona: SparkPersona;
  skin: SparkSkin;
  mode: 'chat' | 'opener' | 'followup';
  chat: Chat;
  followNumber?: number;
  maxFollows?: number;
  gap?: string;
  retryNote?: string;
  burst?: SparkBurst;
}

/** One non-streaming Spark request (Spark chat route, else active connection). */
export async function generateSpark(settings: Settings, input: SparkGenInput, signal?: AbortSignal): Promise<SparkBubble[]> {
  const messages = buildSparkMessages({
    ...input,
    history: sparkHistoryPrompts(input.chat.messages),
    burst: input.burst ?? pickSparkBurst(input.chat.messages),
    status: input.chat.spark?.status ?? seedSparkStatus(input.char.id, input.profile, input.persona, input.chat.messages.length),
    distance: distanceLabel(input.char.id, input.profile),
  });
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.95,
        topP: 0.95,
        maxTokens: Math.min(2000, 500 + reasoningHeadroom(settings)),
        presencePenalty: 0.25,
        frequencyPenalty: 0.2,
      },
    },
    messages,
    { route: settings.taskRoutes?.spark ?? null, signal },
  );
  const bubbles = parseSparkReply(res.content, input.char.name);
  if (bubbles.length === 0) throw new Error('The model sent no message text.');
  return bubbles;
}

/* ------------------------------------------------------------------ */
/* AI dating-profile writer (fills the Spark profile form)             */
/* ------------------------------------------------------------------ */

export const SPARK_PROFILE_MARK = '[Spark profile writer';

export const DEFAULT_SPARK_PROFILE_PROMPT = `You write dating-app profiles for "Spark", a multiverse dating app that connects people across worlds and eras.

Write the profile the person would actually put up: human, specific, a little charming, true to who they are. It is shown as a dating-app bio next to their picture.

Rules:
- headline: max 6 words, playful or intriguing, tied to who they are (job, nature, a quirk). No clichés like "living my best life".
- bio: 2–5 sentences, up to ~520 characters (it can be long and rich), first person (implied), concrete details from their world, a hook that makes someone want to message. No narration ("She is a..."), no lists, no hashtags, no "looking for my partner in crime".
- interests: 4–6 short items (1–3 words each), concrete and in-world, not generic ("travel", "food").
- lookingFor: 2–8 words, e.g. "someone who keeps up".
- age: integer 18–99 only if the card states it or it is obvious; fantasy ages (300-year-old witch) are fine; otherwise estimate plausibly (21–38).
- hidden: 1–3 sentences of PRIVATE facts taken from the card that are NOT shown on the dating profile — backstory, true nature, secrets, fears, things they would only admit later. A real dating profile hides part of who a person is; keep the public profile feeling like a real, appealing profile while hidden preserves the rest so the character stays deep and unique. Do not repeat hidden facts in the bio or headline (a faint hint is fine).
- At most one emoji in the whole profile. Never mention being a character, an AI or a roleplay card. Never contradict the card.
- Respond with ONLY valid JSON, no fences, no commentary: {"age":27,"tagline":"…","bio":"…","interests":["…","…"],"lookingFor":"…","hidden":"…"}`;

export interface SparkProfilePromptInput {
  charName: string;
  description: string;
  personality: string;
  scenario: string;
  tags: string[];
  skin: SparkSkin;
  mode: 'card' | 'persona';
  /** Optional hint from the user (tone, things to mention). */
  idea?: string;
  userName?: string;
  /** Extra card material used when auto-writing a full dating profile from a card. */
  firstMes?: string;
  mesExample?: string;
  systemPrompt?: string;
  lorebook?: string;
}

export function buildSparkProfileMessages(input: SparkProfilePromptInput): PromptMessage[] {
  const info = SPARK_SKINS[input.skin] ?? SPARK_SKINS.spark;
  const sys = [`${SPARK_PROFILE_MARK} — ${info.name}] ${DEFAULT_SPARK_PROFILE_PROMPT}`, '', `MODE: ${input.mode}`];
  if (input.mode === 'card') {
    sys.push(
      `App: ${info.name} (${info.tagline}). Write the dating profile for ${input.charName}.`,
      `Name: ${input.charName}`,
      `Description: ${clip(input.description, 1400) || '—'}`,
      `Personality: ${clip(input.personality, 500) || '—'}`,
      `World / scenario: ${clip(input.scenario, 400) || '—'}`,
      `Tags: ${(input.tags ?? []).slice(0, 12).join(', ') || '—'}`,
      input.firstMes ? `Their opening message on the card (tone reference only): ${clip(input.firstMes, 400)}` : '',
      input.mesExample ? `Example dialogue (tone reference only): ${clip(input.mesExample, 500)}` : '',
      input.systemPrompt ? `Card author instructions (how to play them): ${clip(input.systemPrompt, 500)}` : '',
      input.lorebook ? `Lore / world notes from the card: ${clip(input.lorebook, 800)}` : '',
    );
  } else {
    const who = (input.userName || '').trim() || 'the user';
    sys.push(
      `Write the dating profile for a real person using ${info.name}: ${who}. They are the one swiping.`,
      `About ${who}: ${clip(input.description, 1200) || '— no description given; write something warm, curious and a little funny that fits almost anyone.'}`,
    );
  }
  const user = [
    `Idea from me: ${input.idea?.trim() ? clip(input.idea.trim(), 400) : '(none — surprise me)'}`,
    input.mode === 'card'
      ? `Write ${input.charName}'s dating profile now as JSON.`
      : `Write ${input.userName ? `${input.userName}'s` : 'my'} dating profile now as JSON.`,
  ].join('\n');
  return [
    { role: 'system', content: sys.filter((l) => l !== '').join('\n') },
    { role: 'user', content: user },
  ];
}

export interface SparkProfileDraft {
  age: number | null;
  tagline: string;
  bio: string;
  interests: string[];
  lookingFor: string;
  /** Private facts for the card only — never shown on the public dating profile. */
  hidden: string;
}

/** Profile text cleanup: markdown markers removed but the words kept (unlike cleanSms, *emphasis* stays). */
function cleanProfileText(input: string): string {
  return stripMarkdown(String(input ?? ''))
    .replace(/\*/g, '')
    .replace(/[ 	]+/g, ' ')
    .replace(/\n+/g, ' ')
    .trim();
}

/** Sanitises the model's dating-profile JSON into a draft the edit form can fill in. */
export function parseSparkProfileDraft(raw: string): SparkProfileDraft {
  const obj = extractJsonObject(String(raw ?? ''));
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('The model did not send a usable profile. Try again, or fill the fields in by hand.');
  }
  const o = obj as Record<string, unknown>;
  const ageNum = Number(o.age);
  const age = Number.isFinite(ageNum) && ageNum >= 18 && ageNum <= 5000 ? Math.round(ageNum) : null;
  const tagline = cleanProfileText(String(o.tagline ?? o.headline ?? o.title ?? '')).slice(0, 60);
  const bioRaw = cleanProfileText(String(o.bio ?? o.about ?? o.aboutMe ?? ''));
  const bio = bioRaw.length > 600 ? bioRaw.slice(0, 599).trimEnd() + '…' : bioRaw;
  const interests = parseInterestList(o.interests ?? o.tags).slice(0, 6);
  const lookingFor = cleanProfileText(String(o.lookingFor ?? o.looking_for ?? o.seeking ?? '')).slice(0, 120);
  const hidden = cleanProfileText(String(o.hidden ?? o.secret ?? o.secrets ?? o.private ?? o.privateNotes ?? '')).slice(0, 600);
  if (!tagline && !bio && interests.length === 0) {
    throw new Error('The model sent an empty profile. Try again, or fill the fields in by hand.');
  }
  return { age, tagline, bio, interests, lookingFor, hidden };
}

/** One non-streaming request that drafts a dating profile from a card (or from the user's persona). */
export async function generateSparkProfile(
  settings: Settings,
  input: SparkProfilePromptInput,
  signal?: AbortSignal,
): Promise<SparkProfileDraft> {
  const res = await generateReply(
    {
      ...settings,
      stream: false,
      generation: {
        ...settings.generation,
        temperature: 0.9,
        topP: 0.95,
        maxTokens: Math.min(1600, 420 + reasoningHeadroom(settings)),
        presencePenalty: 0.2,
        frequencyPenalty: 0.2,
      },
    },
    buildSparkProfileMessages(input),
    { route: settings.taskRoutes?.sparkProfile ?? null, signal },
  );
  return parseSparkProfileDraft(res.content);
}

/* ------------------------------------------------------------------ */
/* canned fallbacks (used when the model fails so a chat never dead-ends) */
/* ------------------------------------------------------------------ */

export function fallbackOpener(profile: DatingProfile, charName: string, seed = 0): SparkBubble[] {
  const interest = profile.interests[0];
  const options: SparkBubble[][] = [
    [{ kind: 'text', text: 'ok your profile actually made me stop scrolling 😅' }],
    [{ kind: 'text', text: interest ? `${interest}? bold. tell me more 👀` : 'so… what’s your deal?' }],
    [{ kind: 'text', text: 'hi 👋 you look like trouble. the good kind.' }],
    [{ kind: 'text', text: `${charName} here — officially out of my comfort zone. hi 😌` }],
  ];
  return (options[Math.abs(seed) % options.length] ?? options[0]).map((b) => ({ ...b }));
}

export function fallbackFollowUp(n: number): SparkBubble[] {
  const options: SparkBubble[][] = [
    [{ kind: 'text', text: 'hellooo 👀' }],
    [
      { kind: 'text', text: 'ok leaving me on read, bold move 😌' },
      { kind: 'text', text: 'fine. tell me one dumb thing about your day and I’ll forgive you' },
    ],
    [{ kind: 'text', text: 'so… coffee or chaos? pick one' }],
  ];
  return (options[(Math.max(1, n) - 1) % options.length] ?? options[0]).map((b) => ({ ...b }));
}

/* ------------------------------------------------------------------ */
/* misc formatting                                                     */
/* ------------------------------------------------------------------ */

export function gapText(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60000));
  if (mins < 2) return 'a minute';
  if (mins < 60) return `${mins} minutes`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? 'an hour' : `${hours} hours`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'a day' : `${days} days`;
}

export function sparkDayLabel(ts: number, now = Date.now()): string {
  const d = new Date(ts);
  const today = new Date(now);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(today) - startOf(d)) / 86400000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Short clock for chat bubbles ("21:42"). */
export function sparkClock(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** Picks an emoji for a pretend photo from words in its description. */
export function photoEmoji(of: string): string {
  const t = (of || '').toLowerCase();
  const table: Array<[RegExp, string]> = [
    [/sunset|sunrise|golden hour|dusk/, '🌅'],
    [/sun|daylight|sky|cloud/, '☀️'],
    [/moon|night|stars|star/, '🌙'],
    [/sea|ocean|beach|wave|coast/, '🌊'],
    [/cat|kitten/, '🐱'],
    [/dog|puppy|hound|wolf/, '🐶'],
    [/coffee|cafe|latte|espresso/, '☕'],
    [/tea|cup|mug/, '🍵'],
    [/wine|drink|cocktail|beer|ale|mead/, '🍷'],
    [/food|pizza|pasta|cake|meal|dinner|lunch|breakfast|cook/, '🍜'],
    [/book|library|read/, '📚'],
    [/sword|blade|dagger/, '⚔️'],
    [/castle|tower|palace|fort/, '🏰'],
    [/horse|ride/, '🐴'],
    [/guitar|piano|music|lute/, '🎸'],
    [/forest|tree|wood|garden|flower/, '🌲'],
    [/mountain|cliff|hike/, '⛰️'],
    [/ship|sail|boat/, '⛵'],
    [/dragon/, '🐉'],
    [/snow|winter|ice/, '❄️'],
    [/rain|storm/, '🌧️'],
    [/fire|candle|hearth/, '🔥'],
    [/car|bike|road|drive/, '🚗'],
    [/train|station|metro/, '🚉'],
    [/city|street|neon|skyline/, '🌃'],
    [/guitar|party|friends|group/, '🥂'],
    [/selfie|me|face|smile|mirror/, '🤳'],
    [/outfit|dress|shirt|jacket|boots/, '👗'],
    [/starship|ship|space|orbit|planet|station/, '🛸'],
    [/robot|android|droid|mech/, '🤖'],
    [/letter|note|drawing|sketch|portrait/, '✉️'],
    [/heart|kiss|rose/, '❤️'],
  ];
  for (const [re, emoji] of table) if (re.test(t)) return emoji;
  return '📸';
}

/** Deterministic waveform heights (0.2..1) for a pretend voice note. */
export function voiceWave(seedText: string, count = 26): number[] {
  let h = sparkHash(seedText || 'voice');
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    h = (h * 1103515245 + 12345) >>> 0;
    out.push(0.25 + ((h >>> 8) % 1000) / 1333);
  }
  return out;
}
