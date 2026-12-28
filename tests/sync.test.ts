import { describe, expect, it } from 'vitest';
import { parseRemoteData } from '../src/lib/sync';

const settings = {
  userName: 'Jack',
  connections: [
    { id: 'conn_default', name: 'Main', provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-a', model: 'z-ai/glm-5.3-flash' },
    { id: 'conn_2', name: 'Cheap', provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-b', model: 'cheap/model' },
  ],
  activeConnectionId: 'conn_default',
  presets: [],
};

describe('parseRemoteData (GET /api/data)', () => {
  it('reads the bundled server shape { updatedAt, settings, cards, chats }', () => {
    const out = parseRemoteData({
      updatedAt: { settings: 10, cards: 20, chats: 30 },
      settings,
      cards: [{ id: 'c1', name: 'Laura' }],
      chats: [],
    });
    expect(out.settings?.connections?.map((c) => c.name)).toEqual(['Main', 'Cheap']);
    expect(out.settings?.userName).toBe('Jack');
    expect(out.cards?.length).toBe(1);
    expect(out.chats).toEqual([]);
    expect(out.updatedAt).toEqual({ settings: 10, cards: 20, chats: 30 });
    // nested settings must not be polluted with the collection keys
    expect('cards' in (out.settings as object)).toBe(false);
    expect('updatedAt' in (out.settings as object)).toBe(false);
  });

  it('still accepts a flat payload (settings fields at the top level)', () => {
    const out = parseRemoteData({ ...settings, cards: [], chats: [], updatedAt: { settings: 1 } });
    expect(out.settings?.connections?.length).toBe(2);
    expect(out.settings?.userName).toBe('Jack');
    expect('cards' in (out.settings as object)).toBe(false);
    expect('chats' in (out.settings as object)).toBe(false);
  });

  it('reports "no settings on the server" as null so local settings are kept', () => {
    const out = parseRemoteData({ updatedAt: { settings: 0, cards: 5, chats: 0 }, settings: null, cards: [{ id: 'c1' }], chats: null });
    expect(out.settings).toBeNull();
    expect(out.cards).toEqual([{ id: 'c1' }]);
    expect(out.chats).toBeNull();
    expect(parseRemoteData(null)).toEqual({ settings: null, cards: null, chats: null, updatedAt: undefined });
  });
});
