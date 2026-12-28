import { describe, expect, it } from 'vitest';
import { exportCardV2, normalizeCard, parseCardFile } from '../src/lib/card';
import { embedCardPng, extractPngCard } from '../src/lib/png';
import type { Character } from '../src/types';

const asDataUrl = (bytes: Uint8Array) => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;

/** 1x1 PNG — the smallest valid base for the embedded-card fixtures below. */
const TINY_PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

const V2_DATA = {
  name: 'Lantern Keeper',
  description: `${'Keeper of the harbour lantern. '.repeat(20)}She never lets the light go out.`,
  personality: 'Patient, dry-humoured.',
  scenario: 'A storm-bound lighthouse.',
  first_mes: `*The lamp swings once overhead.* "You picked a poor night for a walk." ${'The wind rattles every window. '.repeat(8)}`,
  alternate_greetings: ['*She looks up from the wick.* "The door sticks — push it."', '*Rain on the glass.* "Mind the stairs."', '*A flare of matchlight.* "Sit. You are dripping."'],
  mes_example: '<START>\n{{user}}: You are still awake?\n{{char}}: The lamp does not sleep.',
  creator: 'Everquill tests',
  tags: ['test', 'v2'],
  extensions: { depth_prompt: { prompt: 'The lantern must never go out.', depth: 3, role: 1 } },
};

const v2Png = () =>
  embedCardPng(TINY_PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: V2_DATA }, 'chara');

describe('SillyTavern PNG cards', () => {
  it('parses a V2 PNG card with avatar and metadata', async () => {
    const bytes = v2Png();
    const [card] = await parseCardFile({ bytes, dataUrl: asDataUrl(bytes) });
    expect(card.name).toBe('Lantern Keeper');
    expect(card.spec).toBe('chara_card_v2');
    expect(card.source).toBe('png');
    expect(card.description.length).toBeGreaterThan(400);
    expect(card.firstMes.length).toBeGreaterThan(200);
    expect(card.avatar?.startsWith('data:image/png;base64,')).toBe(true);
    expect(card.lorebook.entries).toHaveLength(0);
  });

  it('parses a V2 PNG card with alternate greetings and a depth prompt', async () => {
    const [card] = await parseCardFile({ bytes: v2Png() });
    expect(card.alternateGreetings).toHaveLength(3);
    expect(card.alternateGreetings[0]).toContain('The door sticks');
    expect(card.depthPrompt?.prompt).toBe('The lantern must never go out.');
    expect(card.depthPrompt?.depth).toBe(3);
  });

  it('parses a legacy V1 PNG card (no spec wrapper)', async () => {
    const bytes = embedCardPng(
      TINY_PNG,
      {
        name: 'Harbour Cat',
        description: 'A grey cat who rules the pier and accepts no arguments about it. '.repeat(6),
        first_mes: '*It blinks at you slowly, then looks at the fish crate.* ' + 'The gulls circle overhead. '.repeat(5),
      },
      'chara',
    );
    const [card] = await parseCardFile({ bytes });
    expect(card.name).toBe('Harbour Cat');
    expect(card.spec).toBe('v1');
    expect(card.description.length).toBeGreaterThan(300);
    expect(card.firstMes.length).toBeGreaterThan(100);
    expect(card.alternateGreetings).toEqual([]);
  });

  it('rejects a plain PNG without card data', async () => {
    await expect(parseCardFile({ bytes: TINY_PNG })).rejects.toThrow(/no SillyTavern character data/i);
    expect(await extractPngCard(TINY_PNG)).toBeNull();
  });

  it('round-trips a card through embedCardPng (replacing the old chunk)', async () => {
    const bytes = v2Png();
    const card = normalizeCard({ spec: 'chara_card_v2', data: { name: 'Replaced Card', description: 'd', first_mes: 'hi' } }, 'json');
    const v2 = exportCardV2(card);
    const out = embedCardPng(bytes, v2, 'chara');
    expect(out.length).toBeGreaterThan(500);
    const extracted = await extractPngCard(out);
    expect((extracted?.json as { data: { name: string } }).data.name).toBe('Replaced Card');
    // Only one chara text chunk should remain.
    const text = Buffer.from(out).toString('latin1');
    expect(text.split('chara\u0000').length - 1).toBe(1);
    // The PNG still starts with the original signature and IHDR, and ends with IEND.
    expect(Buffer.from(out.subarray(0, 8)).toString('hex')).toBe('89504e470d0a1a0a');
    expect(Buffer.from(out.subarray(out.length - 8, out.length - 4)).toString('ascii')).toBe('IEND');
  });
});

describe('JSON cards (V1 / V2 / V3 shapes)', () => {
  it('normalizes a TavernAI V1 JSON card', async () => {
    const [card] = await parseCardFile({
      text: JSON.stringify({
        name: 'Old Bot',
        description: 'A grumpy librarian.',
        personality: 'Grumpy.',
        scenario: 'In the stacks.',
        first_mes: '*Shh.*',
        mes_example: '{{user}}: hi\n{{char}}: shh',
      }),
    });
    expect(card.name).toBe('Old Bot');
    expect(card.spec).toBe('v1');
    expect(card.firstMes).toBe('*Shh.*');
    expect(card.mesExample).toContain('{{char}}: shh');
  });

  it('normalizes a V0 style card with char_* keys', async () => {
    const card = normalizeCard({
      char_name: 'Ancient Bot',
      char_persona: 'Old description',
      world_scenario: 'Old scenario',
      char_greeting: 'Old greeting',
      example_dialogue: 'Old example',
    });
    expect(card.name).toBe('Ancient Bot');
    expect(card.description).toBe('Old description');
    expect(card.scenario).toBe('Old scenario');
    expect(card.firstMes).toBe('Old greeting');
    expect(card.mesExample).toBe('Old example');
  });

  it('normalizes V2 lorebook entries: positions, keys, flags and roles', async () => {
    const [card] = await parseCardFile({
      text: JSON.stringify({
        spec: 'chara_card_v2',
        spec_version: '2.0',
        data: {
          name: 'Lore Tester',
          first_mes: 'Hello',
          character_book: {
            name: 'Book',
            scan_depth: 6,
            recursive_scanning: true,
            entries: [
              {
                id: 1,
                keys: 'lantern, bell',
                content: 'Before entry',
                position: 'before_char',
                insertion_order: 2,
                enabled: true,
                extensions: { position: 0 },
              },
              {
                id: 2,
                keys: ['night'],
                secondary_keys: ['rain'],
                content: 'After entry',
                position: 'after_char',
                selective: true,
                constant: true,
                case_sensitive: true,
                insertion_order: 5,
                extensions: { position: 1, role: 1 },
              },
              {
                id: 3,
                keys: ['whisper'],
                content: 'Depth entry',
                position: 'after_char',
                extensions: { position: 4, depth: 3, role: 2 },
              },
              {
                id: 4,
                keys: ['off'],
                content: 'Disabled',
                enabled: false,
                position: 'before_char',
                extensions: { position: 0 },
              },
            ],
          },
        },
      }),
    });
    expect(card.lorebook.name).toBe('Book');
    expect(card.lorebook.scanDepth).toBe(6);
    expect(card.lorebook.recursive).toBe(true);
    const [e1, e2, e3, e4] = card.lorebook.entries;
    expect(e1.keys).toEqual(['lantern', 'bell']);
    expect(e1.position).toBe('before');
    expect(e1.insertionOrder).toBe(2);
    expect(e2.position).toBe('after');
    expect(e2.secondaryKeys).toEqual(['rain']);
    expect(e2.selective).toBe(true);
    expect(e2.constant).toBe(true);
    expect(e2.caseSensitive).toBe(true);
    expect(e2.role).toBe('user');
    expect(e3.position).toBe('depth');
    expect(e3.depth).toBe(3);
    expect(e3.role).toBe('assistant');
    expect(e4.enabled).toBe(false);
  });

  it('handles V3 numeric positions and a ccv3-style wrapper', async () => {
    const [card] = await parseCardFile({
      text: JSON.stringify({
        spec: 'chara_card_v3',
        spec_version: '3.0',
        data: {
          name: 'V3 Card',
          first_mes: 'Hi',
          nickname: 'Vee',
          character_book: {
            entries: [
              { id: 1, keys: ['a'], content: 'A', position: 0, enabled: true, extensions: {} },
              { id: 2, keys: ['b'], content: 'B', position: 1, enabled: true, extensions: {} },
              { id: 3, keys: ['c'], content: 'C', position: 4, depth: 2, enabled: true, extensions: { role: 0 } },
            ],
          },
        },
      }),
    });
    expect(card.spec).toBe('chara_card_v3');
    expect(card.lorebook.entries.map((e) => e.position)).toEqual(['before', 'after', 'depth']);
    expect(card.lorebook.entries[2].depth).toBe(2);
  });

  it('exports a V2 card that re-imports identically', () => {
    const original: Character = normalizeCard({
      spec: 'chara_card_v2',
      data: {
        name: 'Round Trip',
        description: 'Desc',
        personality: 'Pers',
        scenario: 'Scen',
        first_mes: 'First',
        mes_example: '<START>\n{{user}}: hi',
        alternate_greetings: ['Alt one'],
        tags: ['a', 'b'],
        creator: 'Tester',
        character_version: '2.1',
        extensions: { fav: true, talkativeness: '0.7', depth_prompt: { prompt: 'Deep', depth: 3, role: 1 } },
        character_book: {
          entries: [
            { id: 9, keys: ['k'], content: 'before', position: 'before_char', extensions: { position: 0 } },
            { id: 10, keys: ['k2'], content: 'after', position: 'after_char', extensions: { position: 1 } },
            { id: 11, keys: ['k3'], content: 'deep', position: 'after_char', extensions: { position: 4, depth: 2, role: 2 } },
          ],
        },
      },
    });
    const exported = exportCardV2(original) as { spec: string; data: Record<string, any> };
    expect(exported.spec).toBe('chara_card_v2');
    expect(exported.data.character_book.entries).toHaveLength(3);

    const again: Character = normalizeCard(exported, 'json');
    expect(again.name).toBe('Round Trip');
    expect(again.firstMes).toBe('First');
    expect(again.alternateGreetings).toEqual(['Alt one']);
    expect(again.tags).toEqual(['a', 'b']);
    expect(again.fav).toBe(true);
    expect(again.talkativeness).toBe('0.7');
    expect(again.depthPrompt).toEqual({ prompt: 'Deep', depth: 3, role: 'user' });
    expect(again.lorebook.entries.map((e) => e.position)).toEqual(['before', 'after', 'depth']);
    expect(again.lorebook.entries[2].depth).toBe(2);
    expect(again.lorebook.entries[2].role).toBe('assistant');
  });

  it('accepts an array of cards in one JSON file', async () => {
    const cards = await parseCardFile({
      text: JSON.stringify([
        { name: 'One', first_mes: '1' },
        { name: 'Two', first_mes: '2' },
        { something: 'else' },
      ]),
    });
    expect(cards.map((c) => c.name)).toEqual(['One', 'Two']);
  });

  it('rejects non-card files', async () => {
    await expect(parseCardFile({ text: 'just some text' })).rejects.toThrow();
    await expect(parseCardFile({ text: '{"foo": 1}' })).rejects.toThrow(/No character card/i);
  });
});
