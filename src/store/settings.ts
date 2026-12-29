import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Connection, ExtensionsConfig, Preset, SamplingConfig, Settings, StatsExtConfig, TaskRoute, ThemeSettings } from '../types';
import { DEFAULT_SETTINGS, OPENROUTER_URL, builtinPresets, clonePreset, newConnection, refreshBuiltinPresets } from '../lib/presets';
import { DEFAULT_SUMMARIZE, DEFAULT_SUMMARIZE_PROMPT, isLegacySummarizePrompt } from '../lib/summarize';
import { DEFAULT_FORMAT_FIX } from '../lib/formatfix';
import { DEFAULT_RPG, DEFAULT_TRACKER, isLegacyStatsPrompt, normalizeClock } from '../lib/stats';
import { DEFAULT_INNER_PROMPT, DEFAULT_INNER_SELF_CONFIG, isLegacyInnerPrompt } from '../lib/innerself';
import { DEFAULT_THOUGHTS } from '../lib/thoughts';
import { DEFAULT_POWERS, newPowerRule } from '../lib/powers';
import { DEFAULT_SEDUCTION } from '../lib/seduction';
import { DEFAULT_SPARK, clampSparkConfig } from '../lib/spark';

export const SETTINGS_KEY = 'everquill.settings.v1';

interface SettingsStore extends Settings {
  update: (patch: Partial<Settings>) => void;
  updateGeneration: (patch: Partial<SamplingConfig>) => void;
  updateTheme: (patch: Partial<ThemeSettings>) => void;
  updateExtension: <K extends keyof ExtensionsConfig>(key: K, patch: Partial<ExtensionsConfig[K]>) => void;
  setActiveConnection: (id: string) => void;
  updateConnection: (id: string, patch: Partial<Connection>) => void;
  deleteConnection: (id: string) => void;
  updateTaskRoute: (task: keyof Settings['taskRoutes'], patch: Partial<TaskRoute>) => void;
  selectPreset: (id: string) => void;
  updatePreset: (id: string, recipe: (p: Preset) => Preset) => void;
  duplicatePreset: (id: string) => string | null;
  addPreset: (preset: Preset) => void;
  deletePreset: (id: string) => void;
  restorePresets: () => void;
}

/** Fields from settings saved before connections existed (one OpenRouter key + one custom endpoint). */
export interface LegacyConnectionFields {
  provider?: 'openrouter' | 'custom';
  openrouterKey?: string;
  openrouterBaseUrl?: string;
  customBaseUrl?: string;
  customKey?: string;
  customModel?: string;
  model?: string;
}

/**
 * Turns persisted settings (old single-endpoint shape or new connections list) into a valid
 * connections block: at least one connection, an existing active id, and a well-formed task route.
 */
export function migrateConnections(
  p: Partial<Settings> & LegacyConnectionFields,
): Pick<Settings, 'connections' | 'activeConnectionId' | 'taskRoutes'> {
  let connections: Connection[] = Array.isArray(p.connections)
    ? p.connections.filter((c): c is Connection => !!c && typeof c.id === 'string')
    : [];

  if (connections.length === 0) {
    if (p.provider === 'custom') {
      connections = [
        newConnection({
          id: 'conn_default',
          name: 'Custom endpoint',
          provider: 'custom',
          baseUrl: p.customBaseUrl || '',
          apiKey: p.customKey || '',
          model: p.customModel || '',
        }),
      ];
    } else {
      connections = [
        newConnection({
          id: 'conn_default',
          name: 'OpenRouter',
          provider: 'openrouter',
          baseUrl: p.openrouterBaseUrl || OPENROUTER_URL,
          apiKey: p.openrouterKey || '',
          model: p.model || '',
        }),
      ];
    }
  }

  connections = connections.map((c) => ({
    ...newConnection({ id: c.id }),
    ...c,
    name: (c.name || 'Connection').trim() || 'Connection',
    provider: c.provider === 'custom' ? 'custom' : 'openrouter',
    baseUrl: c.provider === 'custom' ? (c.baseUrl || '').trim() : c.baseUrl || OPENROUTER_URL,
    apiKey: (c.apiKey || '').trim(),
    model: (c.model || '').trim(),
  }));

  const activeConnectionId = connections.some((c) => c.id === p.activeConnectionId)
    ? (p.activeConnectionId as string)
    : connections[0].id;

  const routeOf = (r: TaskRoute | undefined): TaskRoute => ({
    connectionId:
      r && typeof r.connectionId === 'string' && connections.some((c) => c.id === r.connectionId) ? r.connectionId : null,
    model: r && typeof r.model === 'string' ? r.model.trim() : '',
  });

  return {
    connections,
    activeConnectionId,
    taskRoutes: {
      summarize: routeOf(p.taskRoutes?.summarize),
      greeting: routeOf(p.taskRoutes?.greeting),
      rpg: routeOf(p.taskRoutes?.rpg),
      tracker: routeOf(p.taskRoutes?.tracker),
      preset: routeOf(p.taskRoutes?.preset),
      world: routeOf(p.taskRoutes?.world),
      inner: routeOf(p.taskRoutes?.inner),
      thoughts: routeOf(p.taskRoutes?.thoughts),
      powers: routeOf(p.taskRoutes?.powers),
      seduction: routeOf(p.taskRoutes?.seduction),
      spark: routeOf(p.taskRoutes?.spark),
      sparkProfile: routeOf(p.taskRoutes?.sparkProfile),
      sparkStatus: routeOf(p.taskRoutes?.sparkStatus),
    },
  };
}

/** Strips actions so only serialisable settings remain. */
export function settingsData(s: Settings): Settings {
  return {
    connections: s.connections,
    activeConnectionId: s.activeConnectionId,
    taskRoutes: s.taskRoutes,
    stream: s.stream,
    contextTokens: s.contextTokens,
    generation: s.generation,
    reasoningEffort: s.reasoningEffort,
    thinkingBudget: s.thinkingBudget ?? 0,
    maxWords: s.maxWords,
    minWords: s.minWords ?? 0,
    dialogueShare: s.dialogueShare ?? 50,
    userName: s.userName,
    userDescription: s.userDescription,
    userAvatar: s.userAvatar,
    presetId: s.presetId,
    presets: s.presets,
    worlds: s.worlds ?? [],
    activeWorldIds: s.activeWorldIds ?? [],
    extensions: s.extensions,
    spark: s.spark ?? { ...DEFAULT_SPARK, swiped: {} },
    enterToSend: s.enterToSend,
    autoScroll: s.autoScroll,
    theme: s.theme,
  };
}

/** RPG stats / Tracker: defaults ← current ← persisted, keeping a valid fields array. */
export function mergeStatsConfig(def: StatsExtConfig, current: StatsExtConfig | undefined, persisted: Partial<StatsExtConfig> | undefined): StatsExtConfig {
  const base = current ?? def;
  const p = persisted ?? {};
  const fields = Array.isArray(p.fields) ? p.fields : Array.isArray(base.fields) ? base.fields : def.fields;
  const savedPrompt = typeof p.prompt === 'string' ? p.prompt : typeof base.prompt === 'string' ? base.prompt : def.prompt;
  return {
    ...def,
    ...base,
    ...p,
    enabled: typeof p.enabled === 'boolean' ? p.enabled : !!base.enabled,
    auto: typeof p.auto === 'boolean' ? p.auto : typeof base.auto === 'boolean' ? base.auto : def.auto,
    // an older default prompt is replaced by the current default (user-edited prompts are kept)
    prompt: isLegacyStatsPrompt(savedPrompt) ? def.prompt : savedPrompt,
    fields: fields
      .filter((f) => !!f && typeof f.id === 'string')
      .map((f) => {
        // the old default tracker shipped Time as free text ("evening"): upgrade it to the 24h clock kind
        const defField = def.fields.find((d) => d.id === f.id);
        if (defField?.kind === 'time' && f.kind === 'text') {
          return {
            ...f,
            kind: 'time' as const,
            value: normalizeClock(f.value) ?? defField.value,
            min: undefined,
            max: undefined,
            unit: undefined,
          };
        }
        return { ...f };
      }),
  };
}

/**
 * Merges persisted (or server-synced / backup-restored) settings over a base: fills defaults for new
 * fields, converts legacy single-endpoint fields to connections, refreshes built-in presets.
 */
export function mergePersistedSettings(current: Settings, p: Partial<Settings> & LegacyConnectionFields): Settings {
  const savedSumPrompt = p.extensions?.summarize?.prompt ?? current.extensions.summarize?.prompt;
  return {
    ...current,
    ...p,
    // legacy single-endpoint fields (provider / openrouterKey / model …) are converted to connections
    ...migrateConnections(p),
    generation: { ...current.generation, ...(p.generation ?? {}) },
    theme: { ...current.theme, ...(p.theme ?? {}) },
    extensions: {
      ...current.extensions,
      summarize: {
        ...DEFAULT_SUMMARIZE,
        ...current.extensions.summarize,
        ...(p.extensions?.summarize ?? {}),
        // an older default recap prompt stored in settings gets the current default (hand-edited kept)
        ...(isLegacySummarizePrompt(savedSumPrompt) ? { prompt: DEFAULT_SUMMARIZE_PROMPT } : {}),
      },
      formatting: { ...DEFAULT_FORMAT_FIX, ...current.extensions.formatting, ...(p.extensions?.formatting ?? {}) },
      rpg: mergeStatsConfig(DEFAULT_RPG, current.extensions.rpg, p.extensions?.rpg),
      innerSelf: {
        ...DEFAULT_INNER_SELF_CONFIG,
        ...current.extensions.innerSelf,
        ...(p.extensions?.innerSelf ?? {}),
        // an older default inner-self prompt gets the current (rewrite pass) default; hand-edited ones stay
        ...(isLegacyInnerPrompt(p.extensions?.innerSelf?.prompt ?? current.extensions.innerSelf?.prompt)
          ? { prompt: DEFAULT_INNER_PROMPT }
          : {}),
        goal: String(p.extensions?.innerSelf?.goal ?? current.extensions.innerSelf?.goal ?? DEFAULT_INNER_SELF_CONFIG.goal).slice(0, 600),
        extra: String(p.extensions?.innerSelf?.extra ?? current.extensions.innerSelf?.extra ?? DEFAULT_INNER_SELF_CONFIG.extra).slice(0, 1500),
      },
      tracker: mergeStatsConfig(DEFAULT_TRACKER, current.extensions.tracker, p.extensions?.tracker),
      thoughts: {
        ...DEFAULT_THOUGHTS,
        ...current.extensions.thoughts,
        ...(p.extensions?.thoughts ?? {}),
        maxWords: (() => {
          const v = Number(p.extensions?.thoughts?.maxWords ?? current.extensions.thoughts?.maxWords ?? DEFAULT_THOUGHTS.maxWords);
          return Number.isFinite(v) ? Math.max(15, Math.min(400, Math.round(v))) : DEFAULT_THOUGHTS.maxWords;
        })(),
        historyMessages: (() => {
          const v = Number(p.extensions?.thoughts?.historyMessages ?? current.extensions.thoughts?.historyMessages ?? DEFAULT_THOUGHTS.historyMessages);
          return Number.isFinite(v) ? Math.max(1, Math.min(20, Math.round(v))) : DEFAULT_THOUGHTS.historyMessages;
        })(),
      },
      seduction: {
        ...DEFAULT_SEDUCTION,
        ...current.extensions.seduction,
        ...(p.extensions?.seduction ?? {}),
        dark: p.extensions?.seduction?.dark ?? current.extensions.seduction?.dark ?? DEFAULT_SEDUCTION.dark,
        intensity: (() => {
          const v = p.extensions?.seduction?.intensity ?? current.extensions.seduction?.intensity ?? DEFAULT_SEDUCTION.intensity;
          return v === 'slow' || v === 'relentless' || v === 'steady' ? v : DEFAULT_SEDUCTION.intensity;
        })(),
        historyMessages: (() => {
          const v = Number(p.extensions?.seduction?.historyMessages ?? current.extensions.seduction?.historyMessages ?? DEFAULT_SEDUCTION.historyMessages);
          return Number.isFinite(v) ? Math.max(3, Math.min(40, Math.round(v))) : DEFAULT_SEDUCTION.historyMessages;
        })(),
        goal: String(p.extensions?.seduction?.goal ?? current.extensions.seduction?.goal ?? DEFAULT_SEDUCTION.goal).slice(0, 600),
        prompt: String(p.extensions?.seduction?.prompt ?? current.extensions.seduction?.prompt ?? DEFAULT_SEDUCTION.prompt),
      },
      powers: {
        ...DEFAULT_POWERS,
        ...current.extensions.powers,
        ...(p.extensions?.powers ?? {}),
        rules: (
          Array.isArray(p.extensions?.powers?.rules)
            ? p.extensions!.powers!.rules
            : Array.isArray(current.extensions.powers?.rules)
              ? current.extensions.powers.rules
              : []
        )
          .filter((r) => !!r && typeof r === 'object')
          .map((r) => {
            const base = newPowerRule();
            const kind = r.kind === 'active' || r.kind === 'action' || r.kind === 'passive' ? r.kind : 'passive';
            return {
              id: typeof r.id === 'string' && r.id ? r.id : base.id,
              name: typeof r.name === 'string' ? r.name.slice(0, 80) : base.name,
              rule: typeof r.rule === 'string' ? r.rule.slice(0, 1600) : '',
              kind,
              enabled: r.enabled !== false,
            };
          }),
      },
    },
    spark: clampSparkConfig(current.spark, p.spark),
    thinkingBudget:
      typeof p.thinkingBudget === 'number' && Number.isFinite(p.thinkingBudget)
        ? Math.max(0, p.thinkingBudget)
        : current.thinkingBudget,
    dialogueShare:
      typeof p.dialogueShare === 'number' && Number.isFinite(p.dialogueShare)
        ? Math.max(0, Math.min(100, Math.round(p.dialogueShare)))
        : current.dialogueShare,
    minWords:
      typeof p.minWords === 'number' && Number.isFinite(p.minWords)
        ? Math.max(0, Math.round(p.minWords))
        : (current.minWords ?? 0),
    // saved built-in presets pick up new default blocks (rev bump) without losing user edits
    presets: refreshBuiltinPresets(p.presets, current.presets),
    worlds: Array.isArray(p.worlds)
      ? p.worlds.filter((w) => !!w && typeof w.id === 'string').map((w) => ({ ...w, entries: Array.isArray(w.entries) ? w.entries : [] }))
      : (current.worlds ?? []),
    activeWorldIds: Array.isArray(p.activeWorldIds)
      ? p.activeWorldIds.filter((id): id is string => typeof id === 'string')
      : (current.activeWorldIds ?? []),
  };
}

const wrappedMerge =
  (current: SettingsStore) =>
  (persisted: unknown): SettingsStore =>
    ({ ...current, ...mergePersistedSettings(current, (persisted ?? {}) as Partial<Settings> & LegacyConnectionFields) });

export const useSettings = create<SettingsStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_SETTINGS,

      update: (patch) => set(patch),

      updateGeneration: (patch) => set((s) => ({ generation: { ...s.generation, ...patch } })),

      updateTheme: (patch) => set((s) => ({ theme: { ...s.theme, ...patch } })),

      updateExtension: (key, patch) =>
        set((s) => ({
          extensions: {
            ...s.extensions,
            [key]: { ...s.extensions[key], ...patch },
          },
        })),

      setActiveConnection: (id) => {
        if (!get().connections.some((c) => c.id === id)) return;
        set({ activeConnectionId: id });
      },

      updateConnection: (id, patch) =>
        set((s) => ({ connections: s.connections.map((c) => (c.id === id ? { ...c, ...patch } : c)) })),

      deleteConnection: (id) => {
        const s = get();
        if (s.connections.length <= 1) return;
        const connections = s.connections.filter((c) => c.id !== id);
        const activeConnectionId = s.activeConnectionId === id ? connections[0].id : s.activeConnectionId;
        const clearIfDeleted = (r: TaskRoute): TaskRoute => (r.connectionId === id ? { ...r, connectionId: null } : r);
        const empty: TaskRoute = { connectionId: null, model: '' };
        const taskRoutes = {
          summarize: clearIfDeleted(s.taskRoutes.summarize),
          greeting: clearIfDeleted(s.taskRoutes.greeting ?? empty),
          rpg: clearIfDeleted(s.taskRoutes.rpg ?? empty),
          tracker: clearIfDeleted(s.taskRoutes.tracker ?? empty),
          preset: clearIfDeleted(s.taskRoutes.preset ?? empty),
          world: clearIfDeleted(s.taskRoutes.world ?? empty),
          inner: clearIfDeleted(s.taskRoutes.inner ?? empty),
          thoughts: clearIfDeleted(s.taskRoutes.thoughts ?? empty),
          powers: clearIfDeleted(s.taskRoutes.powers ?? empty),
          seduction: clearIfDeleted(s.taskRoutes.seduction ?? empty),
          spark: clearIfDeleted(s.taskRoutes.spark ?? empty),
          sparkProfile: clearIfDeleted(s.taskRoutes.sparkProfile ?? empty),
          sparkStatus: clearIfDeleted(s.taskRoutes.sparkStatus ?? empty),
        };
        set({ connections, activeConnectionId, taskRoutes });
      },

      updateTaskRoute: (task, patch) =>
        set((s) => ({
          taskRoutes: { ...s.taskRoutes, [task]: { ...s.taskRoutes[task], ...patch } },
        })),

      selectPreset: (id) => {
        const preset = get().presets.find((p) => p.id === id);
        if (!preset) return;
        // Switching presets keeps the user's own Generation values (Max reply tokens etc.) — preset
        // sampling defaults are only applied when "Load preset values" is pressed explicitly.
        set({ presetId: id });
      },

      updatePreset: (id, recipe) =>
        set((s) => ({ presets: s.presets.map((p) => (p.id === id ? recipe(p) : p)) })),

      duplicatePreset: (id) => {
        const src = get().presets.find((p) => p.id === id);
        if (!src) return null;
        const copy = clonePreset(src);
        set((s) => ({ presets: [...s.presets, copy] }));
        return copy.id;
      },

      addPreset: (preset) => set((s) => ({ presets: [...s.presets, preset] })),

      deletePreset: (id) => {
        const s = get();
        if (s.presets.length <= 1) return;
        const remaining = s.presets.filter((p) => p.id !== id);
        set({ presets: remaining, ...(s.presetId === id ? { presetId: remaining[0].id } : {}) });
      },

      restorePresets: () => {
        const state = get();
        const builtins = builtinPresets();
        const builtinIds = new Set(builtins.map((b) => b.id));
        const custom = state.presets.filter((p) => !p.builtin && !builtinIds.has(p.id));
        const presets = [...builtins, ...custom];
        const presetId = presets.some((p) => p.id === state.presetId) ? state.presetId : 'immersive';
        set({ presets, presetId });
      },
    }),
    {
      name: SETTINGS_KEY,
      version: 2,
      partialize: (s): Settings => settingsData(s),
      merge: (persisted, current) => wrappedMerge(current)(persisted),
    },
  ),
);
