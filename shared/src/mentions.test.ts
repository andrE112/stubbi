import { describe, expect, it } from 'vitest';
import { mentionAddress, mentionTargets, parseMentionAddress } from './mentions.ts';

describe('parseMentionAddress', () => {
  it('reads every kind of mention, and writes the same address back', () => {
    const addresses = [
      'mention:7',
      'mention:group:3',
      'mention:all',
      'mention:role:SUPPORT',
      'mention:role:ADMIN',
    ];
    for (const address of addresses) {
      const target = parseMentionAddress(address);
      expect(target).not.toBeNull();
      expect(mentionAddress(target!)).toBe(address);
    }
  });

  it('refuses anything else', () => {
    for (const address of ['mention:', 'mention:abc', 'mention:role:REQUESTER', 'https://x.y']) {
      expect(parseMentionAddress(address)).toBeNull();
    }
  });
});

describe('mentionTargets', () => {
  it('finds every mention in a text by its address, in the order written', () => {
    const text =
      'Hi [@Sam Support](mention:7), please ask [@Network team](mention:group:3).\n' +
      'Also [@all](mention:all) and [@Admin](mention:role:ADMIN).';
    expect(mentionTargets(text)).toEqual([
      { kind: 'person', userId: 7 },
      { kind: 'group', groupId: 3 },
      { kind: 'all' },
      { kind: 'role', role: 'ADMIN' },
    ]);
  });

  it('goes by the address, not by a name someone typed', () => {
    // A typed "@Sam Support" is just text, and a normal link is no mention.
    expect(mentionTargets('@Sam Support see [the docs](https://example.com)')).toEqual([]);
    // The name in brackets can be anything: only the address counts.
    expect(mentionTargets('[@Ada Admin](mention:7)')).toEqual([{ kind: 'person', userId: 7 }]);
    expect(mentionTargets('[@x](mention:nobody)')).toEqual([]);
  });
});
