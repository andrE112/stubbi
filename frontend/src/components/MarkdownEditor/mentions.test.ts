import { describe, expect, it } from 'vitest';
import {
  findMentionQuery,
  matchesName,
  mentionToken,
  safeIdPart,
  suggestMentions,
} from './mentions.ts';

describe('findMentionQuery', () => {
  it('finds the "@word" before the cursor', () => {
    expect(findMentionQuery('@', 1)).toEqual({ start: 0, query: '' });
    expect(findMentionQuery('Hi @Sam Su', 10)).toEqual({ start: 3, query: 'Sam Su' });
    expect(findMentionQuery('Line\n@ad', 8)).toEqual({ start: 5, query: 'ad' });
  });

  it('only counts an "@" at the start or after a space', () => {
    expect(findMentionQuery('mail@example', 12)).toBeNull();
    expect(findMentionQuery('[@Sam Support](mention:3) ', 26)).toBeNull();
  });

  it('stops at a line break and looks only before the cursor', () => {
    expect(findMentionQuery('@Sam\nnext', 9)).toBeNull();
    expect(findMentionQuery('Hi @Sam', 2)).toBeNull();
  });
});

describe('matchesName', () => {
  it('matches the start of any word, ignoring case', () => {
    expect(matchesName('Sam Support', '')).toBe(true);
    expect(matchesName('Sam Support', 'SA')).toBe(true);
    expect(matchesName('Sam Support', 'sup')).toBe(true);
    expect(matchesName('Sam Support', 'sam s')).toBe(true);
    expect(matchesName('Sam Support', 'am')).toBe(false);
    expect(matchesName('Sam Support', 'sam x')).toBe(false);
  });
});

describe('suggestMentions', () => {
  it('suggests at most 8 candidates', () => {
    const many = Array.from({ length: 10 }, (_, index) => ({
      key: `person-${index + 1}`,
      name: `Person ${index + 1}`,
      address: `mention:${index + 1}`,
    }));
    expect(suggestMentions(many, 'per')).toHaveLength(8);
  });

  it('matches on the name only, not on the detail', () => {
    const group = {
      key: 'group-3',
      name: 'Network team',
      address: 'mention:group:3',
      detail: 'Group',
    };
    expect(suggestMentions([group], 'net')).toEqual([group]);
    expect(suggestMentions([group], 'gro')).toEqual([]);
  });
});

describe('mentionToken', () => {
  it("writes a Markdown link to the candidate's address", () => {
    expect(mentionToken({ key: 'person-3', name: 'Sam Support', address: 'mention:3' })).toBe(
      '[@Sam Support](mention:3)',
    );
    expect(mentionToken({ key: 'group-3', name: 'Network team', address: 'mention:group:3' })).toBe(
      '[@Network team](mention:group:3)',
    );
    expect(mentionToken({ key: 'all', name: 'all', address: 'mention:all' })).toBe(
      '[@all](mention:all)',
    );
  });

  it('escapes brackets and backslashes in the name, so the link text stays whole', () => {
    expect(mentionToken({ key: 'person-5', name: 'Al [IT]', address: 'mention:5' })).toBe(
      '[@Al \\[IT\\]](mention:5)',
    );
    expect(mentionToken({ key: 'group-1', name: 'A\\B', address: 'mention:group:1' })).toBe(
      '[@A\\\\B](mention:group:1)',
    );
  });
});

describe('safeIdPart', () => {
  it('keeps letters, digits, "-" and "_", and replaces the rest', () => {
    expect(safeIdPart('person-3')).toBe('person-3');
    expect(safeIdPart('role-SUPPORT')).toBe('role-SUPPORT');
    expect(safeIdPart('a b:c"d')).toBe('a-b-c-d');
  });
});
