import { describe, expect, it } from 'vitest';
import { buildBackup, parseBackup } from '../src/lib/files';
import { DEFAULT_SETTINGS, builtinPresets } from '../src/lib/presets';
import { blankCharacter } from '../src/lib/card';
import type { Chat, Settings } from '../src/types';

const card = { ...blankCharacter(), name: 'Backup Buddy', firstMes: 'Hello' };
const chat: Chat = {
  id: 'chat_1',
  characterId: card.id,
  title: 'A test story',
  createdAt: 1,
  updatedAt: 2,
  messages: [{ id: 'm1', role: 'assistant', content: 'Hello', createdAt: 1 }],
};
const settings: Settings = { ...DEFAULT_SETTINGS, userName: 'Hakai', presets: builtinPresets() };

describe('backup round trip', () => {
  it('serialises and parses a full backup', () => {
    const raw = JSON.stringify(buildBackup(settings, [card], [chat]));
    const parsed = parseBackup(raw);
    expect(parsed.app).toBe('everquill');
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.cards[0].name).toBe('Backup Buddy');
    expect(parsed.chats[0].messages[0].content).toBe('Hello');
    expect(parsed.settings.userName).toBe('Hakai');
    expect(parsed.settings.presets.map((p) => p.id)).toContain('immersive');
  });

  it('rejects files that are not Everquill backups', () => {
    expect(() => parseBackup('not json')).toThrow(/not valid JSON/i);
    expect(() => parseBackup('{"app":"other","cards":[],"chats":[]}')).toThrow(/not an Everquill backup/i);
    expect(() => parseBackup('{"app":"everquill","cards":"nope"}')).toThrow(/not an Everquill backup/i);
  });
});
