export type InjectRole = 'system' | 'user' | 'assistant';

export type LorePosition = 'before' | 'after' | 'depth';

export interface LoreEntry {
  id: string;
  name: string;
  keys: string[];
  secondaryKeys: string[];
  content: string;
  enabled: boolean;
  constant: boolean;
  selective: boolean;
  caseSensitive: boolean;
  insertionOrder: number;
  position: LorePosition;
  depth: number;
  role: InjectRole;
  comment?: string;
}

export interface Lorebook {
  name: string;
  entries: LoreEntry[];
  scanDepth: number;
  tokenBudget: number;
  recursive: boolean;
}

export interface DepthPrompt {
  prompt: string;
  depth: number;
  role: InjectRole;
}

/* ------------------------------------------------------------------ */
/* Inner selves — a hidden counterpart for every AI character          */
/* ------------------------------------------------------------------ */

/** One inner self belonging to an AI character (never to {{user}}). */
export interface InnerSelfDef {
  id: string;
  /** Name of the AI character on this card it belongs to. */
  character: string;
  name: string;
  /** What it is: nature, relation to its counterpart. */
  role: string;
  /** What it wants — the drive behind its choices. */
  goal: string;
  /** Default look / outfit. */
  appearance: string;
  color: string;
  /** Behaviour rules (editable). */
  rules: string;
  /** How often it tends to appear, 0 (rare) … 10 (nearly every reply). */
  frequency: number;
  enabled: boolean;
}

export type InnerPresence = 'speak' | 'act' | 'watch' | 'wander';

/** One inner-self beat shown under a reply as its own colored bubble. */
export interface InnerSelfPost {
  selfId: string;
  name: string;
  color: string;
  presence: InnerPresence;
  /** Inner actions / scene (no dialogue). */
  actions: string;
  /** Telepathic lines. */
  speech: string;
  /** Took temporary control of its counterpart in this beat. */
  tookOver?: boolean;
}

/** Everything an inner self remembers and carries between replies. */
export interface InnerSelfState {
  mood: string;
  outfit: string;
  location: string;
  jealousy: number;
  control: number;
  /** Its current goal — may drift from the card's starting goal as it changes. */
  goal: string;
  /** Its own personality, starting close to its counterpart's and drifting as it changes. */
  personality: string;
  /** Its own feelings toward {{user}} / its counterpart (e.g. "secretly in love with Hakai, resents Mirelle"). */
  feelings: string;
  /** How far it has crept into its counterpart's desires (0–100, slow-building; not body control). */
  corruption: number;
  memories: string[];
}

/** Snapshot stored on a message (per swipe): the bubbles shown and the state after that reply. */
export interface InnerSelfMessageData {
  /** Rewritten reply with inline inner-self markup (replaces the stage-1 reply when present). */
  reply?: string;
  posts: InnerSelfPost[];
  state: Record<string, InnerSelfState>;
}

/** Inner selves extension config (Settings → Extensions). */
export interface InnerSelfConfig {
  enabled: boolean;
  /** How often inner selves show up: rare / normal / often. */
  frequency: 'rare' | 'normal' | 'often';
  /** Slow-building temporary control of the counterpart — off by default. */
  takeover: boolean;
  /** Global goal shared by every inner self (extension-level goal, {{user}}/{{char}} macros work). */
  goal: string;
  /** Additional info for the inner selves — e.g. "an inner self is falling in love with {{user}}". */
  extra: string;
  /** Global writer instruction for the inner-self model (editable). */
  prompt: string;
}

export interface Character {
  id: string;
  name: string;
  avatar?: string;
  description: string;
  personality: string;
  scenario: string;
  firstMes: string;
  alternateGreetings: string[];
  /**
   * Texts of openings written by the AI greeting writer (internal, not exported into cards).
   * The writer skips them as style examples so it keeps learning from the card author's own openings.
   */
  aiOpenings?: string[];
  mesExample: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  creatorNotes: string;
  tags: string[];
  creator: string;
  characterVersion: string;
  talkativeness: string;
  fav: boolean;
  lorebook: Lorebook;
  depthPrompt?: DepthPrompt;
  /** Inner selves defined for this card (AI characters only — {{user}} never has one). */
  inners?: InnerSelfDef[];
  /** Optional Spark dating-app profile (derived from the card when missing, editable in Spark mode). */
  dating?: DatingProfile;
  source: 'png' | 'json' | 'builtin' | 'manual';
  spec: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  /** Alternative texts for assistant messages (greetings + regenerations). content === swipes[swipeIndex]. */
  swipes?: string[];
  swipeIndex?: number;
  /** True for the first message of a chat when it is the character's greeting (openings swipe instead of regenerating). */
  greeting?: boolean;
  createdAt: number;
  pending?: boolean;
  error?: string;
  reasoning?: string;
  hidden?: boolean;
  /** Inner-self bubbles + state for the current swipe (Inner selves extension). */
  inner?: InnerSelfMessageData;
  /** Per-swipe inner data (parallel to `swipes`); `inner` mirrors the current swipe. */
  innerSwipes?: (InnerSelfMessageData | null)[];
  /** Reply finished but is held behind a loading animation while inner selves are written. */
  revealing?: boolean;
  /** Spark dating-app message media (a pretend photo or voice note instead of / beside text). */
  sparkMedia?: SparkMedia;
  /** Private thoughts of the character for the current swipe (Thoughts extension). */
  thoughts?: string;
  /** Per-swipe thoughts (parallel to `swipes`); `thoughts` mirrors the current swipe. */
  thoughtsSwipes?: (string | null)[];
  meta?: {
    model?: string;
    preset?: string;
    promptTokens?: number;
    completionTokens?: number;
    durationMs?: number;
    lore?: string[];
  };
}

/** One recap in a chat's numbered recap list (Story recap extension). */
export interface ChatRecap {
  id: string;
  /** Recap text (sent in the prompt in place of the messages this recap covers). */
  text: string;
  /** id of the last message this recap covers; the recaps cover everything up to the last recap's lastId. */
  lastId: string;
  /** How many visible messages this recap covers (display only). */
  covered: number;
  createdAt: number;
  /** Set when a covered message was edited / deleted / swiped after this recap was written. */
  stale?: boolean;
}

export interface Chat {
  id: string;
  characterId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  /** Story recap list written by the Summarize extension — numbered 1, 2, 3 … in order. */
  recaps?: ChatRecap[];
  /** Per-chat values of the RPG stats extension (field id → value), see settings.extensions.rpg.fields. */
  rpg?: Record<string, TrackValue>;
  rpgUpdatedAt?: number;
  /** Per-chat values of the Tracker extension (field id → value), see settings.extensions.tracker.fields. */
  tracker?: Record<string, TrackValue>;
  trackerUpdatedAt?: number;
  /** Live campaign state of the Seduction extension for this chat. */
  scheme?: SeductionState;
  /** Set for Spark (dating-app mode) chats — hidden from the roleplay chat lists and engine. */
  mode?: 'spark';
  /** Spark match state (seen marker, follow-ups). */
  spark?: SparkChatState;
}

/** Summarize extension — condenses older messages into a recap that replaces them in the prompt. */
export interface SummarizeConfig {
  enabled: boolean;
  auto: boolean;
  /** Summarize once more than this many messages are not covered by the recap. */
  threshold: number;
  /** Newest messages that are always sent verbatim. */
  keepRecent: number;
  /** Older messages are summarized in complete groups of this size — one numbered recap per group. */
  groupSize: number;
  /** Target length of the recap in words. */
  maxWords: number;
  /** Instruction for the summarizer model ({{char}} / {{user}} macros work). */
  prompt: string;
}

/** Formatting-fix extension: repairs stray markdown markers in finished replies (all local). */
export interface FormatFixConfig {
  enabled: boolean;
  /** Balance **bold** markers (close an unclosed one, drop a stray one). */
  bold: boolean;
  /** Balance *italic* markers (never touches `* item` bullet lines). */
  italics: boolean;
  /** Close unclosed "quotes" / “curly quotes”, drop a trailing stray one, collapse "" duplicates. */
  quotes: boolean;
}

/** One tracked value of the Stats & Tracker extensions. */
export type TrackKind = 'meter' | 'number' | 'text' | 'bool' | 'time';
export type TrackValue = number | string | boolean;

export interface TrackField {
  id: string;
  label: string;
  /** Icon key (see STAT_ICONS in src/lib/stats.ts). */
  icon: string;
  /** Hex colour for the bar / chip accent. */
  color: string;
  kind: TrackKind;
  /** Default value for chats that don't have one yet. */
  value: TrackValue;
  /** meter/number range (meters default 0..100). */
  min?: number;
  max?: number;
  /** number suffix/prefix, e.g. "$" or "°C". */
  unit?: string;
}

/** Config of the RPG stats / Tracker extensions — same shape, different defaults. */
export interface StatsExtConfig {
  enabled: boolean;
  /** Ask the model to refresh the values after every character reply. */
  auto: boolean;
  fields: TrackField[];
  /** Instruction for the updater model ({{char}} / {{user}} work). */
  prompt: string;
}

/* ------------------------------------------------------------------ */
/* Spark — dating-app game mode (cards become profiles; texting only)  */
/* ------------------------------------------------------------------ */

/** Which "dating app" a card sees: a modern phone app, an arcane mirror, or a neural link. */
export type SparkSkin = 'spark' | 'mirror' | 'holo';

/** A card's dating profile — auto-derived from the card, editable in Spark mode. */
export interface DatingProfile {
  age: number | null;
  /** One-line headline, e.g. "Knight of the pale court". */
  tagline: string;
  bio: string;
  interests: string[];
  lookingFor: string;
  /** Override the auto-detected app skin. */
  skin?: SparkSkin;
  /** Private facts from the card that are NOT shown on the dating profile — kept for the character to reveal slowly. */
  hidden?: string;
}

/** One output bubble of a Spark reply (text, pretend photo, or voice note). */
export type SparkBubble =
  | { kind: 'text'; text: string }
  | { kind: 'photo'; of: string; caption?: string }
  | { kind: 'voice'; text: string; sec: number };

/** Imaginary media in a Spark message: a staged photo or a voice note (rendered as HTML, no real file). */
export interface SparkMedia {
  type: 'photo' | 'voice';
  /** Photo: what the picture shows (also picks the visual). Voice: spoken words (transcript). */
  of?: string;
  text?: string;
  caption?: string;
  /** Voice note length in seconds. */
  sec?: number;
}

/** Relationship stage derived from a match's hidden interest/trust numbers. */
export type SparkStage = 'matched' | 'chatting' | 'flirting' | 'crushing' | 'smitten' | 'cooling';

/** Hidden status tracker for one Spark match — updated in the background after each reply. */
export interface SparkStatus {
  /** 0..100 how drawn the character is to you. */
  interest: number;
  /** 0..100 how safe / open they feel. */
  trust: number;
  /** One or two words, e.g. "amused". */
  mood: string;
  stage: SparkStage;
  /** Things you did that bothered them (short phrases, cumulative). */
  redFlags: string[];
  /** One sentence: what the character secretly thinks about you right now. */
  notes: string;
  updatedAt: number;
  source: 'seed' | 'ai' | 'code';
}

/** Per-chat Spark state stored on the chat. */
export interface SparkChatState {
  matchedAt: number;
  /** When the user last viewed this chat (unread = assistant messages newer than this). */
  seenAt?: number;
  /** Consecutive unanswered follow-ups the character sent. */
  follows: number;
  followTimes?: number[];
  /** Hidden status tracker of this match. */
  status?: SparkStatus;
}

/** Spark mode settings (your own dating profile, follow-up behaviour, swiped cards). */
export interface SparkConfig {
  age: number | null;
  city: string;
  bio: string;
  interests: string;
  /** Characters may send their own follow-up messages when you don't reply. */
  doubleText: boolean;
  /** Seconds without an answer before a follow-up is considered. */
  doubleTextDelay: number;
  /** Maximum unanswered follow-ups per chat before they stop. */
  maxFollows: number;
  /** Cards already swiped: 'p' = passed, 'l' = liked. */
  swiped: Record<string, 'p' | 'l'>;
  /** Track hidden status (interest, trust, mood, red flags, secret impression) after each reply. */
  statusEnabled: boolean;
  /** Show the hidden status in the chat header (off = tracker still steers the character, you just don't see it). */
  showStatus: boolean;
  /** Editable instruction for the hidden status tracker. */
  statusPrompt: string;
}

export interface ExtensionsConfig {
  summarize: SummarizeConfig;
  formatting: FormatFixConfig;
  rpg: StatsExtConfig;
  tracker: StatsExtConfig;
  innerSelf: InnerSelfConfig;
  thoughts: ThoughtsConfig;
  powers: PowersConfig;
  seduction: SeductionConfig;
}

/** Thoughts extension config: a short private thought bubble under every reply. */
export interface ThoughtsConfig {
  enabled: boolean;
  /** Hard word cap for each thought (default 100). */
  maxWords: number;
  /** How many recent messages of the scene are sent with the thought request (default 5). */
  historyMessages: number;
  /** Editable writer instruction ({maxWords}, {{char}} and {{user}} are substituted). */
  prompt: string;
}

/** How a power rule works: always true (passive), a power {{user}} can use (active), or a triggered act (action). */
export type PowerKind = 'passive' | 'active' | 'action';

/** One high-priority rule of the story's "power game" — e.g. "{{user}} is irresistible; nobody can lie to them". */
export interface PowerRule {
  id: string;
  name: string;
  /** The rule as the model should obey it ({{user}} / {{char}} macros work). */
  rule: string;
  kind: PowerKind;
  enabled: boolean;
}

/** Powers extension config: always-on high-priority rules that change how the world reacts. */
export interface PowersConfig {
  enabled: boolean;
  rules: PowerRule[];
  /** Instruction for the AI helper that expands a short idea into a full rule. */
  expandPrompt: string;
}

/** Seduction extension — {{char}} runs a long, clever campaign to win {{user}}. */
export type SeductionStage = 'attraction' | 'courtship' | 'intimacy' | 'devotion' | 'obsession' | 'family';
export type SeductionRisk = 'low' | 'medium' | 'high';
export type SeductionIntensity = 'slow' | 'steady' | 'relentless';

/** One move in {{char}}'s campaign — chosen or invented by the planner. */
export interface SeductionTactic {
  name: string;
  /** One-sentence description of the angle. */
  approach: string;
  /** Concrete actions/beats {{char}} will perform over the coming replies. */
  moves: string[];
  risk: SeductionRisk;
  dark: boolean;
}

/** The live campaign state of one chat — written by the planner, read by the prompt. */
export interface SeductionState {
  stage: SeductionStage;
  /** 0..100 how far {{char}} has won {{user}} over. */
  progress: number;
  /** 0..100 how much {{user}} is resisting / guarded right now. */
  resistance: number;
  tactic: SeductionTactic | null;
  /** Exactly what {{char}} will do or say in the next reply. */
  nextMove: string;
  /** Secret line of what {{char}} really wants right now. */
  secretThought?: string;
  /** Recently used tactic names (newest last) — the planner must not repeat them. */
  usedTactics: string[];
  updatedAt: number;
  source: 'seed' | 'ai' | 'code';
}

/** Seduction extension config. */
export interface SeductionConfig {
  enabled: boolean;
  /** How fast the campaign may move per reply. */
  intensity: SeductionIntensity;
  /** What {{char}} is out to win ({{user}} / {{char}} macros work). */
  goal: string;
  /** Allow dark tactics — manipulation, staging, isolation, possessiveness, even fictional abduction. */
  dark: boolean;
  /** How many recent messages the planner reads (default 10). */
  historyMessages: number;
  /** Planner instruction (editable). */
  prompt: string;
}

export interface RuleBlock {
  id: string;
  label: string;
  content: string;
  /** Revision of a library block (bumped when its default text improves; see refreshBuiltinPresets). */
  rev?: number;
  enabled: boolean;
  /** Message role the block is sent as (SillyTavern-style prompt role). */
  role: InjectRole;
  /**
   * 'main' = stacked with the system prompt in list order (a non-system role becomes its own message
   * right after the system prompt, before the chat history).
   * 'chat' = injected into the chat history at `depth` (messages from the end, 0 = after the newest one).
   */
  mode: 'main' | 'chat';
  depth: number;
}

export interface AuthorNoteConfig {
  enabled: boolean;
  content: string;
  depth: number;
  role: InjectRole;
  /** Insert the note every N messages (1 = every turn). */
  interval: number;
}

export interface SamplingConfig {
  temperature: number;
  topP: number;
  maxTokens: number;
  presencePenalty: number;
  frequencyPenalty: number;
}

export interface Preset {
  id: string;
  name: string;
  description: string;
  builtin?: boolean;
  /** Revision of the built-in definition (bumped when new default rules are added; see refreshBuiltinPresets). */
  rev?: number;
  systemPrompt: string;
  includeExamples: boolean;
  lorebook: boolean;
  blocks: RuleBlock[];
  jailbreak: { enabled: boolean; content: string };
  authorNote: AuthorNoteConfig;
  sampling: SamplingConfig;
}

export interface ThemeSettings {
  accent: string;
  fontScale: number;
  glow: number;
  bubble: 'glass' | 'flat' | 'bordered';
  chatWidth: 'narrow' | 'comfortable' | 'wide';
  showAvatars: boolean;
  showTimestamps: boolean;
  showReasoning: boolean;
  /** Left sidebar (characters list) hidden on tablet/desktop widths — re-open with the header button. */
  sidebarHidden?: boolean;
}

export type ReasoningEffort = 'auto' | 'off' | 'minimal' | 'low' | 'medium' | 'high';

/** One API endpoint: an OpenRouter key, a local server, a proxy — anything OpenAI-compatible. */
export interface Connection {
  id: string;
  name: string;
  provider: 'openrouter' | 'custom';
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** Optional per-task override: which connection and (optionally) which model a job should use. */
export interface TaskRoute {
  /** null / undefined = follow the active chat connection. */
  connectionId?: string | null;
  /** '' = use the connection's own model. */
  model?: string;
}

export interface TaskRoutes {
  /** Story recap (Summarize extension). */
  summarize: TaskRoute;
  /** AI greeting writer (Greeting tab → Write a greeting with AI). */
  greeting?: TaskRoute;
  /** RPG stats updater extension. */
  rpg?: TaskRoute;
  /** Chat tracker updater extension. */
  tracker?: TaskRoute;
  /** AI preset builder (Settings → Prompt & rules → Build with AI). */
  preset?: TaskRoute;
  /** AI world generator (Settings → Worlds → Generate world). */
  world?: TaskRoute;
  /** Inner selves writer (Inner selves extension). */
  inner?: TaskRoute;
  /** Silent private-thoughts writer (Thoughts extension). */
  thoughts?: TaskRoute;
  /** AI helper that expands a power idea into a full rule (Powers extension). */
  powers?: TaskRoute;
  /** Seduction campaign planner (Seduction extension). */
  seduction?: TaskRoute;
  /** Spark dating-app chats (openers, replies, follow-ups). */
  spark?: TaskRoute;
  /** Spark AI dating-profile writer. */
  sparkProfile?: TaskRoute;
  /** Spark hidden match-status tracker. */
  sparkStatus?: TaskRoute;
}

/**
 * A standalone world / worldbook: world facts and rules that can be switched on across characters.
 * Entries reuse the lorebook entry shape — constant entries are always injected, keyword entries fire
 * when one of their keys appears in recent chat.
 */
export interface World {
  id: string;
  name: string;
  description: string;
  entries: LoreEntry[];
  scanDepth: number;
  tokenBudget: number;
  recursive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Settings {
  /** API endpoints. The active one drives chat; task routes can borrow another (e.g. a cheap summarizer). */
  connections: Connection[];
  activeConnectionId: string;
  taskRoutes: TaskRoutes;
  stream: boolean;
  contextTokens: number;
  generation: SamplingConfig;
  /** OpenRouter `reasoning.effort` control — 'auto' leaves the model default untouched. */
  reasoningEffort: ReasoningEffort;
  /** Cap on how many tokens a thinking model may spend on reasoning (OpenRouter `reasoning.max_tokens`). 0 = default. */
  thinkingBudget: number;
  /** Soft cap injected into the prompt as an extra rule ("at most N words"). */
  maxWords: number;
  /** Soft floor injected into the prompt ("at least N words"). 0 = no minimum. */
  minWords: number;
  /** Minimum share (percent) of each reply that should be {{char}} speaking in quotes. 0 = rule off. */
  dialogueShare: number;
  userName: string;
  userDescription: string;
  /** Data URL of the user's own profile picture shown beside their messages. */
  userAvatar: string;
  presetId: string;
  presets: Preset[];
  /** Standalone worldbooks (world rules/facts), editable in Settings → Worlds. */
  worlds: World[];
  /** Ids of worlds that are switched on for every chat. */
  activeWorldIds: string[];
  /** Optional add-ons — everything off by default. */
  extensions: ExtensionsConfig;
  /** Spark dating-app mode (your profile + swipes). */
  spark: SparkConfig;
  enterToSend: boolean;
  autoScroll: boolean;
  theme: ThemeSettings;
}

export interface PromptMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface PromptStats {
  promptTokens: number;
  systemTokens: number;
  historyKept: number;
  historyTotal: number;
  dropped: number;
  loreMatched: string[];
  injections: number;
  budget: number;
}

export interface ModelInfo {
  id: string;
  name: string;
  context?: number;
  promptPrice?: string;
  completionPrice?: string;
  modalities?: string;
}

export interface GeneratedResult {
  content: string;
  reasoning: string;
  finishReason: string | null;
  usage?: { promptTokens?: number; completionTokens?: number };
}
