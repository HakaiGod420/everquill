import type { Character, DepthPrompt, InnerSelfDef, InjectRole, LoreEntry, Lorebook } from '../types';
import { INNER_COLORS, DEFAULT_INNER_RULES } from './innerself';
import { normalizeDatingProfile } from './spark';
import { embedCardPng, extractPngCard, isPng } from './png';
import { bytesToDataUrl, num, uid } from './util';

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return fallback;
}

function strArr(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v
      .map((x) => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : ''))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (typeof v === 'string' && v.trim()) {
    return v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function roleOf(v: unknown): InjectRole {
  if (v === 1 || v === '1' || v === 'user') return 'user';
  if (v === 2 || v === '2' || v === 'assistant' || v === 'char') return 'assistant';
  return 'system';
}

function roleNum(r: InjectRole): number {
  return r === 'user' ? 1 : r === 'assistant' ? 2 : 0;
}

export function emptyLorebook(): Lorebook {
  return { name: '', entries: [], scanDepth: 4, tokenBudget: 0, recursive: false };
}

export function blankCharacter(): Character {
  const now = Date.now();
  return {
    id: uid('char'),
    name: '',
    description: '',
    personality: '',
    scenario: '',
    firstMes: '',
    alternateGreetings: [],
    mesExample: '',
    systemPrompt: '',
    postHistoryInstructions: '',
    creatorNotes: '',
    tags: [],
    creator: '',
    characterVersion: '',
    talkativeness: '0.5',
    fav: false,
    lorebook: emptyLorebook(),
    source: 'manual',
    spec: 'everquill',
    createdAt: now,
    updatedAt: now,
  };
}

/* ------------------------------------------------------------------ */
/* V1/V2/V3 -> internal Character                                      */
/* ------------------------------------------------------------------ */

/** Maps a SillyTavern V2/V3 character_book entry to our LoreEntry. */
export function normalizeLoreEntry(raw: unknown, index: number): LoreEntry {
  const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const ext = (e.extensions && typeof e.extensions === 'object' ? e.extensions : {}) as Record<string, any>;

  const keys = strArr(e.keys ?? e.key ?? e.keywords);
  const secondaryKeys = strArr(e.secondary_keys ?? e.secondaryKeys ?? e.keysecondary);

  let position: LoreEntry['position'] = 'before';
  const posRaw = e.position;
  const extPos = typeof ext.position === 'number' ? ext.position : undefined;

  if (typeof posRaw === 'string') {
    if (posRaw === 'after_char') position = 'after';
    else if (posRaw === 'before_char') position = 'before';
    else if (posRaw === 'depth' || /depth/i.test(posRaw)) position = 'depth';
  } else if (typeof posRaw === 'number') {
    if (posRaw === 0) position = 'before';
    else if (posRaw === 1) position = 'after';
    else position = 'depth';
  } else if (extPos !== undefined) {
    if (extPos === 0) position = 'before';
    else if (extPos === 1) position = 'after';
    else position = 'depth';
  }
  // A numeric extensions.position is a stronger hint than a missing/ambiguous string position.
  if (extPos !== undefined && position !== 'depth') {
    if (extPos === 0) position = 'before';
    else if (extPos === 1) position = 'after';
    else position = 'depth';
  }

  const depth = Math.max(0, Math.round(num(ext.depth ?? e.depth, 4)));
  const name = str(e.name ?? e.comment ?? '').trim() || `Lore ${index + 1}`;

  return {
    id: str(e.id) || uid('lore'),
    name,
    keys,
    secondaryKeys,
    content: str(e.content),
    enabled: e.enabled !== false && e.disable !== true,
    constant: e.constant === true,
    selective: e.selective === true,
    caseSensitive: e.case_sensitive === true || ext.case_sensitive === true,
    insertionOrder: Math.round(num(e.insertion_order ?? e.order ?? e.priority, index)),
    position,
    depth,
    role: roleOf(ext.role ?? e.role),
    comment: str(e.comment) || undefined,
  };
}

function normalizeLorebook(raw: unknown): Lorebook {
  if (!raw || typeof raw !== 'object') return emptyLorebook();
  const b = raw as Record<string, any>;
  const entriesRaw: unknown[] = Array.isArray(b.entries) ? b.entries : [];
  return {
    name: str(b.name),
    entries: entriesRaw.map((e, i) => normalizeLoreEntry(e, i)),
    scanDepth: Math.max(1, Math.round(num(b.scan_depth, 4))),
    tokenBudget: Math.max(0, Math.round(num(b.token_budget, 0))),
    recursive: b.recursive_scanning === true,
  };
}

/**
 * Accepts any SillyTavern-flavoured card object (V1 TavernAI, V1 "chara", V2, V3, or an
 * already-normalized object) and returns a complete Character.
 */
/** Keeps a card's own inner-selves list when a saved/imported card is normalised. */
export function normalizeInners(raw: unknown): InnerSelfDef[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: InnerSelfDef[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const name = str(o.name).trim();
    if (!name) continue;
    const freq = Number(o.frequency);
    out.push({
      id: str(o.id) || uid('inner'),
      character: str(o.character).trim(),
      name: name.slice(0, 80),
      role: str(o.role),
      goal: str(o.goal),
      appearance: str(o.appearance),
      color: /^#[0-9a-fA-F]{3,8}$/.test(str(o.color)) ? str(o.color) : INNER_COLORS[out.length % INNER_COLORS.length],
      rules: str(o.rules) || DEFAULT_INNER_RULES,
      frequency: Number.isFinite(freq) ? Math.max(0, Math.min(10, Math.round(freq))) : 6,
      enabled: o.enabled !== false,
    });
  }
  return out;
}

export function normalizeCard(raw: unknown, source: Character['source'] = 'json', avatar?: string): Character {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  let data: Record<string, any> = obj;
  const spec = str(obj.spec);

  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    const d = obj.data as Record<string, any>;
    // V2/V3 wrappers always have spec + data; some third-party exports only have data.
    if (spec || d.name !== undefined || d.first_mes !== undefined) data = d;
  }

  const extensions = (data.extensions && typeof data.extensions === 'object' ? data.extensions : {}) as Record<string, any>;
  const talk = extensions.talkativeness ?? data.talkativeness;
  const favRaw = extensions.fav ?? data.fav;

  let depthPrompt: DepthPrompt | undefined;
  const dp = extensions.depth_prompt;
  if (dp && typeof dp === 'object' && str(dp.prompt).trim()) {
    depthPrompt = {
      prompt: str(dp.prompt),
      depth: Math.max(0, Math.round(num(dp.depth, 4))),
      role: roleOf(dp.role),
    };
  }

  let avatarUrl = avatar && avatar.trim() ? avatar : undefined;
  if (!avatarUrl && typeof data.avatar === 'string' && /^(data:image\/|https?:\/\/)/.test(data.avatar)) {
    avatarUrl = data.avatar;
  }
  if (!avatarUrl && typeof extensions.avatar === 'string' && /^(data:image\/|https?:\/\/)/.test(extensions.avatar)) {
    avatarUrl = extensions.avatar;
  }

  const firstMes = str(data.first_mes ?? data.char_greeting ?? data.greeting);
  const alternateGreetings = strArr(data.alternate_greetings).filter((g) => g.trim() && g.trim() !== firstMes.trim());

  const now = Date.now();
  return {
    id: uid('char'),
    name: str(data.name ?? data.char_name).trim() || 'Unnamed Character',
    avatar: avatarUrl,
    description: str(data.description ?? data.char_persona),
    personality: str(data.personality),
    scenario: str(data.scenario ?? data.world_scenario),
    firstMes,
    alternateGreetings,
    mesExample: str(data.mes_example ?? data.example_dialogue),
    systemPrompt: str(data.system_prompt),
    postHistoryInstructions: str(data.post_history_instructions),
    creatorNotes: str(data.creator_notes ?? data.creatorcomment),
    tags: strArr(data.tags),
    creator: str(data.creator ?? data.created_by ?? data.author),
    characterVersion: str(data.character_version ?? data.char_version),
    talkativeness: talk === undefined ? '0.5' : String(talk),
    fav: favRaw === true || favRaw === 'true' || favRaw === 1,
    lorebook: normalizeLorebook(data.character_book ?? data.world_info ?? data.lorebook),
    inners: normalizeInners(data.inners),
    dating: normalizeDatingProfile(data.dating ?? extensions.dating),
    depthPrompt,
    source,
    spec: spec || (data.first_mes !== undefined ? 'v1' : 'everquill'),
    createdAt: now,
    updatedAt: now,
  };
}

export function isLikelyCard(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const o = obj as Record<string, any>;
  const d = o.data && typeof o.data === 'object' ? o.data : o;
  return (
    typeof d.name === 'string' ||
    typeof d.first_mes === 'string' ||
    typeof d.char_name === 'string' ||
    typeof d.description === 'string' ||
    typeof d.char_persona === 'string'
  );
}

export interface CardFileInput {
  name?: string;
  bytes?: Uint8Array;
  text?: string;
  dataUrl?: string;
}

/** Parses a .png or .json character card file into one or more Characters. */
export async function parseCardFile(input: CardFileInput): Promise<Character[]> {
  const { bytes, dataUrl } = input;
  let text = input.text;

  if (bytes && isPng(bytes)) {
    const extracted = await extractPngCard(bytes);
    if (!extracted) {
      throw new Error('This PNG has no SillyTavern character data (no "chara" chunk). Is it the original artwork rather than a card?');
    }
    const avatar = dataUrl ?? bytesToDataUrl(bytes, 'image/png');
    const card = extracted.json as Record<string, any>;
    if (Array.isArray(card)) {
      return card.filter(isLikelyCard).map((c) => normalizeCard(c, 'png', avatar));
    }
    if (!card || typeof card !== 'object') throw new Error('The card data in this PNG is not a JSON object.');
    return [normalizeCard(card, 'png', avatar)];
  }

  if (text === undefined && bytes) text = new TextDecoder().decode(bytes);
  if (text === undefined) throw new Error('Empty file.');
  text = text.replace(/^\uFEFF/, '').trim();
  if (!text) throw new Error('Empty file.');

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Unsupported file. Import a SillyTavern character card as PNG or JSON.');
  }

  const items = Array.isArray(json) ? json : [json];
  const cards: Character[] = [];
  for (const item of items) {
    if (!isLikelyCard(item)) continue;
    cards.push(normalizeCard(item, 'json'));
  }
  if (cards.length === 0) throw new Error('No character card found in that JSON.');
  return cards;
}

/* ------------------------------------------------------------------ */
/* internal Character -> V2 export                                     */
/* ------------------------------------------------------------------ */

export function exportCardV2(char: Character): Record<string, unknown> {
  const entries = char.lorebook.entries.map((e) => ({
    id: e.id,
    keys: e.keys,
    secondary_keys: e.secondaryKeys,
    comment: e.name,
    content: e.content,
    constant: e.constant,
    selective: e.selective,
    insertion_order: e.insertionOrder,
    enabled: e.enabled,
    position: e.position === 'before' ? 'before_char' : 'after_char',
    case_sensitive: e.caseSensitive,
    name: e.name,
    priority: e.insertionOrder,
    extensions: {
      position: e.position === 'before' ? 0 : e.position === 'after' ? 1 : 4,
      depth: e.depth,
      role: roleNum(e.role),
      selectiveLogic: 0,
      exclude_recursion: false,
      prevent_recursion: false,
      delay_until_recursion: false,
      probability: 100,
      useProbability: true,
      display_index: 0,
      group: '',
      group_override: false,
      group_weight: 100,
      scan_depth: null,
      match_whole_words: null,
      case_sensitive: null,
      automation_id: '',
      vectorized: false,
      sticky: 0,
      cooldown: 0,
      delay: 0,
      order: e.insertionOrder,
      use_group_scoring: false,
    },
  }));

  const extensions: Record<string, unknown> = {
    talkativeness: char.talkativeness || '0.5',
    fav: char.fav,
    world: '',
  };
  if (char.depthPrompt?.prompt) {
    extensions.depth_prompt = {
      prompt: char.depthPrompt.prompt,
      depth: char.depthPrompt.depth,
      role: roleNum(char.depthPrompt.role),
    };
  }
  if (char.avatar && char.avatar.startsWith('data:')) extensions.avatar = char.avatar;

  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: char.name,
      description: char.description,
      personality: char.personality,
      scenario: char.scenario,
      first_mes: char.firstMes,
      mes_example: char.mesExample,
      creator_notes: char.creatorNotes,
      system_prompt: char.systemPrompt,
      post_history_instructions: char.postHistoryInstructions,
      alternate_greetings: char.alternateGreetings,
      character_book:
        entries.length > 0
          ? {
              name: char.lorebook.name || `${char.name}'s Lorebook`,
              description: '',
              scan_depth: char.lorebook.scanDepth,
              token_budget: char.lorebook.tokenBudget || null,
              recursive_scanning: char.lorebook.recursive,
              extensions: {},
              entries,
            }
          : null,
      tags: char.tags,
      creator: char.creator,
      character_version: char.characterVersion,
      extensions,
    },
  };
}

/** Re-embeds the card into its PNG avatar (V2 `chara` chunk) and returns PNG bytes. */
export function exportCardPngBytes(char: Character): Uint8Array {
  if (!char.avatar || !char.avatar.startsWith('data:image/png')) {
    throw new Error('This character has no PNG avatar to embed the card into. Export JSON instead.');
  }
  const b64 = char.avatar.slice(char.avatar.indexOf(',') + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (!isPng(bytes)) throw new Error('The stored avatar is not a valid PNG.');
  const card = exportCardV2(char) as Record<string, unknown>;
  return embedCardPng(bytes, card, 'chara');
}

export function safeFileName(name: string): string {
  return (name.trim() || 'character').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').slice(0, 80);
}
