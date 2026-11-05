import { describe, expect, it } from 'vitest';
import { findMentionQuery, matchesName, mentionToken, suggestPeople } from './mentions.ts';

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

describe('suggestPeople', () => {
  it('suggests at most 8 people', () => {
    const many = Array.from({ length: 10 }, (_, index) => ({
      id: index + 1,
      fullName: `Person ${index + 1}`,
    }));
    expect(suggestPeople(many, 'per')).toHaveLength(8);
  });
});

describe('mentionToken', () => {
  it('writes a Markdown link to the person', () => {
    expect(mentionToken({ id: 3, fullName: 'Sam Support' })).toBe('[@Sam Support](mention:3)');
  });

  it('escapes brackets in the name, so the link text stays whole', () => {
    expect(mentionToken({ id: 5, fullName: 'Al [IT]' })).toBe('[@Al \\[IT\\]](mention:5)');
  });
});
