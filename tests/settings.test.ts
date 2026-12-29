import { describe, expect, it } from 'vitest';
import { migrateConnections, useSettings } from '../src/store/settings';

describe('connections migration', () => {
  it('turns the old OpenRouter-only settings into a single connection', () => {
    const m = migrateConnections({
      provider: 'openrouter',
      openrouterKey: 'sk-or-old',
      openrouterBaseUrl: 'https://openrouter.ai/api/v1',
      model: 'deepseek/deepseek-r1',
    });
    expect(m.connections).toHaveLength(1);
    expect(m.connections[0]).toMatchObject({
      name: 'OpenRouter',
      provider: 'openrouter',
      apiKey: 'sk-or-old',
      model: 'deepseek/deepseek-r1',
      baseUrl: 'https://openrouter.ai/api/v1',
    });
    expect(m.activeConnectionId).toBe(m.connections[0].id);
    expect(m.taskRoutes.summarize).toEqual({ connectionId: null, model: '' });
  });

  it('turns the old custom-endpoint settings into a custom connection', () => {
    const m = migrateConnections({ provider: 'custom', customBaseUrl: 'http://127.0.0.1:11434/v1', customModel: 'qwen3' });
    expect(m.connections[0]).toMatchObject({ provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3', apiKey: '' });
  });

  it('keeps an existing connections list intact and repairs stale references', () => {
    const m = migrateConnections({
      connections: [
        { id: 'a', name: 'Main', provider: 'openrouter', baseUrl: '', apiKey: 'k', model: 'm1' },
        { id: 'b', name: 'Cheap', provider: 'custom', baseUrl: 'http://x/v1', apiKey: '', model: 'm2' },
      ],
      activeConnectionId: 'gone',
      taskRoutes: { summarize: { connectionId: 'b', model: 'small' } },
    });
    expect(m.connections.map((c) => c.id)).toEqual(['a', 'b']);
    expect(m.connections[0].baseUrl).toBe('https://openrouter.ai/api/v1'); // default filled in
    expect(m.activeConnectionId).toBe('a');
    expect(m.taskRoutes.summarize).toEqual({ connectionId: 'b', model: 'small' });

    const orphan = migrateConnections({
      connections: [{ id: 'a', name: 'Main', provider: 'openrouter', baseUrl: '', apiKey: '', model: '' }],
      activeConnectionId: 'a',
      taskRoutes: { summarize: { connectionId: 'deleted', model: '' } },
    });
    expect(orphan.taskRoutes.summarize.connectionId).toBeNull();
  });
});

describe('preset selection vs generation values', () => {
  it('switching presets keeps the user’s Max reply tokens and other Generation values', () => {
    const store = useSettings.getState();
    const keep = { ...store.generation };
    const keepPreset = store.presetId;
    const other = store.presets.find((p) => p.id !== store.presetId) ?? store.presets[0];
    store.updateGeneration({ maxTokens: 5000 });
    useSettings.getState().selectPreset(other.id);
    const now = useSettings.getState();
    expect(now.presetId).toBe(other.id);
    expect(now.generation.maxTokens).toBe(5000);
    store.updateGeneration(keep);
    useSettings.getState().selectPreset(keepPreset);
  });
});
