import { describe, expect, it } from 'vitest';
import { applyFormat, changedRange } from './formatting.ts';
import type { Format, TextState } from './formatting.ts';

/** Text with the selection marked by [ and ] (or just | for a cursor). */
function state(marked: string): TextState {
  if (marked.includes('|')) {
    const start = marked.indexOf('|');
    return { text: marked.replace('|', ''), start, end: start };
  }
  const start = marked.indexOf('[');
  const end = marked.indexOf(']') - 1;
  return { text: marked.replace('[', '').replace(']', ''), start, end };
}

/** The result written the same way, so expectations are easy to read. */
function show({ text, start, end }: TextState): string {
  if (start === end) return `${text.slice(0, start)}|${text.slice(start)}`;
  return `${text.slice(0, start)}[${text.slice(start, end)}]${text.slice(end)}`;
}

function format(marked: string, kind: Format) {
  return show(applyFormat(state(marked), kind));
}

describe('toolbar formatting', () => {
  it('wraps the selection for bold, italic and inline code', () => {
    expect(format('Printer is [broken] again', 'bold')).toBe('Printer is **[broken]** again');
    expect(format('Printer is [broken] again', 'italic')).toBe('Printer is _[broken]_ again');
    expect(format('Run [ipconfig] please', 'code')).toBe('Run `[ipconfig]` please');
  });

  it('inserts a selected placeholder when nothing is selected', () => {
    expect(format('Hello |', 'bold')).toBe('Hello **[bold text]**');
    expect(format('|', 'italic')).toBe('_[italic text]_');
  });

  it('turns several selected lines into a code block', () => {
    expect(format('[line 1\nline 2]', 'code')).toBe('```\n[line 1\nline 2]\n```');
  });

  it('builds a link with the address selected', () => {
    expect(format('See [the manual]', 'link')).toBe('See [the manual]([https://])');
    expect(format('|', 'link')).toBe('[link text]([https://])');
  });

  it('starts every selected line for quotes, headings and lists', () => {
    expect(format('[a\nb]', 'quote')).toBe('> a\n> b|');
    expect(format('Intro\nSteps|', 'heading')).toBe('Intro\n### Steps|');
    expect(format('[a\nb]', 'bulletList')).toBe('- a\n- b|');
    expect(format('[a\nb\nc]', 'numberedList')).toBe('1. a\n2. b\n3. c|');
    expect(format('[Check cable\nRestart]', 'taskList')).toBe('- [ ] Check cable\n- [ ] Restart|');
  });

  it('works on whole lines even when the selection starts in the middle of one', () => {
    expect(format('first\nsec[ond\nthi]rd\nlast', 'bulletList')).toBe(
      'first\n- second\n- third|\nlast',
    );
  });
});

describe('changedRange', () => {
  it('finds the one part that differs', () => {
    expect(changedRange('hello world', 'hello **world**')).toEqual({
      from: 6,
      to: 11,
      insert: '**world**',
    });
    expect(changedRange('**bold** text', 'bold text')).toEqual({ from: 0, to: 8, insert: 'bold' });
  });

  it('handles repeated letters at the seam without counting them twice', () => {
    // "aa" -> "aaa": one "a" added, not a range that overlaps itself.
    expect(changedRange('aa', 'aaa')).toEqual({ from: 2, to: 2, insert: 'a' });
    expect(changedRange('aaa', 'aa')).toEqual({ from: 2, to: 3, insert: '' });
  });

  it('is empty for an unchanged text', () => {
    expect(changedRange('same', 'same')).toEqual({ from: 4, to: 4, insert: '' });
  });
});
