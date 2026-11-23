import { describe, expect, it } from 'vitest';
import { summarize, summarizeRatings } from './index.ts';

// Small helpers the help pages and the reports share.

describe('summarize (article previews)', () => {
  it('drops the signs that only format the text', () => {
    const markdown = [
      '# Printer',
      '> **Note:** restart it _first_.',
      '- [x] Check the `cable`',
      '1. Open [the guide](https://example.com/guide) ![photo](attachment:a.png)',
    ].join('\n');
    expect(summarize(markdown)).toBe(
      'Printer Note: restart it first. Check the cable Open the guide',
    );
  });

  it('keeps a short text as it is', () => {
    expect(summarize('Restart the router.')).toBe('Restart the router.');
  });

  it('cuts a long text at a word and marks the cut', () => {
    const text = 'word '.repeat(50).trim();
    const summary = summarize(text, 22);
    expect(summary).toBe('word word word word…');
    expect(summary.length).toBeLessThanOrEqual(23);
  });

  it('cuts inside a very long word rather than leaving almost nothing', () => {
    expect(summarize(`ab ${'x'.repeat(40)}`, 20)).toBe(`ab ${'x'.repeat(17)}…`);
  });
});

describe('summarizeRatings', () => {
  it('counts the stars and rounds the average to one decimal', () => {
    expect(summarizeRatings([5, 4, 4, 1])).toEqual({
      count: 4,
      average: 3.5,
      byStars: [1, 0, 0, 2, 1],
    });
    expect(summarizeRatings([5, 4, 4]).average).toBe(4.3);
  });

  it('has no average without ratings', () => {
    expect(summarizeRatings([])).toEqual({ count: 0, average: null, byStars: [0, 0, 0, 0, 0] });
  });
});
