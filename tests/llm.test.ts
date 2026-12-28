import { describe, expect, it } from 'vitest';
import { buildRequestBody, resolveTarget } from '../src/lib/llm';
import { DEFAULT_SETTINGS, OPENROUTER_URL, builtinPresets, newConnection } from '../src/lib/presets';
import type { Settings } from '../src/types';

function withConnections(list: Settings['connections'], active: string, over: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, connections: list, activeConnectionId: active, presets: builtinPresets(), ...over };
}

const main = newConnection({
  id: 'c_main',
  name: 'OpenRouter main',
  provider: 'openrouter',
  baseUrl: OPENROUTER_URL,
  apiKey: 'sk-or-test',
  model: 'deepseek/deepseek-r1',
});

const local = newConnection({
  id: 'c_local',
  name: 'Ollama',
  provider: 'custom',
  baseUrl: 'http://127.0.0.1:11434/v1',
  apiKey: '',
  model: 'qwen3',
});

const base = withConnections([main, local], 'c_main');
const msgs = [{ role: 'user' as const, content: 'hello' }];

describe('connections — resolveTarget', () => {
  it('uses the active connection for chat', () => {
    expect(resolveTarget(base)).toMatchObject({ connectionId: 'c_main', baseUrl: OPENROUTER_URL, model: 'deepseek/deepseek-r1' });
    expect(resolveTarget(withConnections([main, local], 'c_local'))).toMatchObject({
      connectionId: 'c_local',
      provider: 'custom',
      model: 'qwen3',
    });
  });

  it('follows a task route to another connection and/or model, and falls back when it is gone', () => {
    expect(resolveTarget(base, { connectionId: 'c_local' })).toMatchObject({ connectionId: 'c_local', model: 'qwen3' });
    expect(resolveTarget(base, { connectionId: 'c_local', model: 'llama3.1:8b' })).toMatchObject({
      connectionId: 'c_local',
      model: 'llama3.1:8b',
    });
    expect(resolveTarget(base, { model: 'openai/gpt-4o-mini' })).toMatchObject({
      connectionId: 'c_main',
      model: 'openai/gpt-4o-mini',
    });
    expect(resolveTarget(base, { connectionId: 'deleted', model: '' })).toMatchObject({ connectionId: 'c_main' });
  });
});

describe('buildRequestBody — reasoning effort', () => {
  it('omits the reasoning field on auto', () => {
    expect('reasoning' in buildRequestBody({ ...base, reasoningEffort: 'auto' }, msgs)).toBe(false);
  });

  it('sends OpenRouter effort levels verbatim', () => {
    for (const effort of ['minimal', 'low', 'medium', 'high'] as const) {
      expect(buildRequestBody({ ...base, reasoningEffort: effort }, msgs).reasoning).toEqual({ effort });
    }
  });

  it('maps off to effort none', () => {
    expect(buildRequestBody({ ...base, reasoningEffort: 'off' }, msgs).reasoning).toEqual({ effort: 'none' });
  });

  it('never sends reasoning to custom OpenAI-compatible endpoints', () => {
    const custom = withConnections([main, local], 'c_local', { reasoningEffort: 'high' });
    expect('reasoning' in buildRequestBody(custom, msgs)).toBe(false);
  });

  it('applies the model of the route it is given', () => {
    const body = buildRequestBody(base, msgs, { connectionId: 'c_main', model: 'openai/gpt-4o-mini' });
    expect(body.model).toBe('openai/gpt-4o-mini');
    // ...and a custom endpoint route stays free of OpenRouter-only fields
    const viaLocal = buildRequestBody({ ...base, reasoningEffort: 'high' }, msgs, { connectionId: 'c_local' });
    expect(viaLocal.model).toBe('qwen3');
    expect('reasoning' in viaLocal).toBe(false);
    expect('stream_options' in viaLocal).toBe(false);
  });

  it('sends a thinking budget as reasoning.max_tokens (OpenRouter only)', () => {
    expect(buildRequestBody({ ...base, reasoningEffort: 'auto', thinkingBudget: 2048 }, msgs).reasoning).toEqual({
      max_tokens: 2048,
    });
    // OpenRouter rejects effort + max_tokens together — an explicit budget replaces the effort level
    expect(buildRequestBody({ ...base, reasoningEffort: 'high', thinkingBudget: 4096 }, msgs).reasoning).toEqual({
      max_tokens: 4096,
    });
    // ...and never both, whatever the settings say
    for (const effort of ['minimal', 'low', 'medium', 'high'] as const) {
      for (const thinkingBudget of [0, 1024, 4096]) {
        const r = buildRequestBody({ ...base, reasoningEffort: effort, thinkingBudget }, msgs).reasoning as any;
        if (r && 'max_tokens' in r) expect('effort' in r).toBe(false);
      }
    }
    // effort off wins: no budget is sent
    expect(buildRequestBody({ ...base, reasoningEffort: 'off', thinkingBudget: 4096 }, msgs).reasoning).toEqual({
      effort: 'none',
    });
    const custom = withConnections([main, local], 'c_local', { reasoningEffort: 'high', thinkingBudget: 2048 });
    expect('reasoning' in buildRequestBody(custom, msgs)).toBe(false);
  });

  it('keeps the regular sampling fields', () => {
    const body = buildRequestBody(base, msgs);
    expect(body.model).toBe('deepseek/deepseek-r1');
    expect(body.max_tokens).toBe(DEFAULT_SETTINGS.generation.maxTokens);
    expect(body.stream).toBe(true);
    expect(body.temperature).toBe(DEFAULT_SETTINGS.generation.temperature);
  });
});
