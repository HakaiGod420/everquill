import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateReply } from '../src/lib/llm';
import { DEFAULT_SETTINGS, builtinPresets } from '../src/lib/presets';
import type { Settings } from '../src/types';

const base: Settings = {
  ...DEFAULT_SETTINGS,
  connections: [
    { id: 'c1', name: 'OR', provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-test', model: 'thinking/model' },
  ],
  activeConnectionId: 'c1',
  presets: builtinPresets(),
};

const msgs = [{ role: 'user' as const, content: 'hi' }];

function sse(payloads: string[]): Response {
  return new Response(
    new ReadableStream({
      start(c) {
        const enc = new TextEncoder();
        for (const p of payloads) c.enqueue(enc.encode(p));
        c.close();
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('empty / reasoning-only replies', () => {
  it('rejects a stream whose tokens ran out while thinking (reasoning only, finish length)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sse([
          'data: {"choices":[{"delta":{"reasoning":"Let me think..."},"finish_reason":null}]}\n',
          'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n',
          'data: [DONE]\n',
        ]),
      ),
    );
    await expect(generateReply({ ...base, stream: true }, msgs)).rejects.toThrow(/ran out of reply tokens/i);
  });

  it('rejects a stream that only produced thinking text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sse([
          'data: {"choices":[{"delta":{"reasoning":"thinking"},"finish_reason":null}]}\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n',
          'data: [DONE]\n',
        ]),
      ),
    );
    await expect(generateReply({ ...base, stream: true }, msgs)).rejects.toThrow(/thinking but no reply text/i);
  });

  it('rejects a stream that ended without any content', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => sse(['data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n', 'data: [DONE]\n'])),
    );
    await expect(generateReply({ ...base, stream: true }, msgs)).rejects.toThrow(/empty response/i);
  });

  it('rejects a plain JSON reply that only contains reasoning with finish length', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content: '', reasoning: 'thinking…' }, finish_reason: 'length' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await expect(generateReply({ ...base, stream: false }, msgs)).rejects.toThrow(/ran out of reply tokens/i);
  });

  it('still resolves a normal stream that thinks first and then answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sse([
          'data: {"choices":[{"delta":{"reasoning":"thinking"},"finish_reason":null}]}\n',
          'data: {"choices":[{"delta":{"content":"Hello"},"finish_reason":null}]}\n',
          'data: {"choices":[{"delta":{"content":" there."},"finish_reason":null}]}\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n',
          'data: [DONE]\n',
        ]),
      ),
    );
    const out = await generateReply({ ...base, stream: true }, msgs);
    expect(out.content).toBe('Hello there.');
    expect(out.reasoning).toBe('thinking');
  });
});
