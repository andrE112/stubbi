import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Markdown } from './Markdown.tsx';

afterEach(cleanup);

function renderMarkdown(text: string) {
  return render(<Markdown text={text} />).container;
}

describe('Markdown', () => {
  it('formats what the toolbar can write', () => {
    const page = renderMarkdown(
      [
        '### Steps',
        '',
        '**Bold**, _italic_ and `code`',
        '',
        '> A quote',
        '',
        '- one',
        '- two',
        '',
        '1. first',
        '',
        '- [x] done',
        '- [ ] open',
      ].join('\n'),
    );

    expect(page.querySelector('strong')?.textContent).toBe('Bold');
    expect(page.querySelector('em')?.textContent).toBe('italic');
    expect(page.querySelector('code')?.textContent).toBe('code');
    expect(page.querySelector('blockquote')?.textContent).toContain('A quote');
    expect(page.querySelectorAll('ul li').length).toBeGreaterThanOrEqual(2);
    expect(page.querySelector('ol li')?.textContent).toBe('first');

    // Task lists show read-only checkboxes.
    const boxes = Array.from(page.querySelectorAll('input[type="checkbox"]'));
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, false]);
    expect(boxes.every((box) => (box as HTMLInputElement).disabled)).toBe(true);
  });

  it('turns headings into small headings below the page sections', () => {
    renderMarkdown('# Big\n\n## Smaller');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
      'Big',
      'Smaller',
    ]);
  });

  it('starts the headings of a help article at h2, right under the page title', () => {
    render(<Markdown text={'# Steps\n\n## First\n\n### Detail'} isArticle />);
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Steps');
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('First');
    expect(screen.getByRole('heading', { level: 4 }).textContent).toBe('Detail');
  });

  it('keeps single line breaks as written', () => {
    const page = renderMarkdown('Line one\nLine two');
    // The text keeps its line break; CSS (white-space: pre-line) shows it.
    expect(page.querySelector('p')?.textContent).toBe('Line one\nLine two');
  });

  it('opens links in a new tab without giving the other site access', () => {
    renderMarkdown('[Manual](https://example.com/manual)');
    const link = screen.getByRole('link', { name: 'Manual' });
    expect(link.getAttribute('href')).toBe('https://example.com/manual');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer nofollow');
  });

  // The safety rules: nothing a person writes may run as code in someone else's browser.
  it('never puts raw HTML from the text into the page', () => {
    const page = renderMarkdown(
      'Hi <script>alert(1)</script> <img src=x onerror="alert(2)"> <b onclick="x()">b</b>',
    );
    expect(page.querySelector('script')).toBeNull();
    expect(page.querySelector('img')).toBeNull();
    expect(page.querySelector('b')).toBeNull();
    expect(page.innerHTML).not.toContain('onerror');
    expect(page.innerHTML).not.toContain('onclick');
  });

  it('removes javascript: and data: links', () => {
    const page = renderMarkdown(
      '[click](javascript:alert(1)) and [data](data:text/html;base64,PHNjcmlwdD4=)',
    );
    // The words stay, as plain text: no link that goes nowhere.
    expect(page.querySelectorAll('a')).toHaveLength(0);
    expect(page.textContent).toContain('click');
  });

  it('shows a mention as a highlighted name, not as a link', () => {
    const page = renderMarkdown('Thanks [@Sam Support](mention:3)!');
    const chip = screen.getByText('@Sam Support');
    expect(chip.tagName).toBe('SPAN');
    expect(chip.className).toContain('mention');
    expect(page.querySelectorAll('a')).toHaveLength(0);
  });

  it('shows every kind of mention as a highlighted name: person, group, @all, role', () => {
    const page = renderMarkdown(
      '[@Sam Support](mention:3) [@Network team](mention:group:7) [@all](mention:all) ' +
        '[@Support](mention:role:SUPPORT) [@Admin](mention:role:ADMIN)',
    );
    for (const name of ['@Sam Support', '@Network team', '@all', '@Support', '@Admin']) {
      const chip = screen.getByText(name);
      expect(chip.tagName).toBe('SPAN');
      expect(chip.className).toContain('mention');
    }
    expect(page.querySelectorAll('a')).toHaveLength(0);
  });

  it('treats malformed group and role addresses as no mention', () => {
    const page = renderMarkdown(
      '[a](mention:group:x) [b](mention:role:REQUESTER) [c](mention:everyone) [d](mention:group:)',
    );
    expect(page.querySelectorAll('a')).toHaveLength(0);
    expect(page.querySelectorAll('span')).toHaveLength(0);
    expect(page.textContent).toContain('a b c d');
  });

  it('only treats "mention:" with a number as a mention', () => {
    const page = renderMarkdown(
      '[x](mention:abc) [y](mention:3x) [z](mention:javascript:alert(1)) [@Ada](mention:1)',
    );
    // The broken ones are plain text: no chip, and no link either.
    expect(page.querySelectorAll('a')).toHaveLength(0);
    expect(screen.getByText('@Ada').tagName).toBe('SPAN');
    expect(page.querySelectorAll('span')).toHaveLength(1);
    expect(page.textContent).toContain('x');
  });

  it('does not load images from other websites, but keeps their description', () => {
    const page = renderMarkdown('![screenshot of the error](https://tracker.example/pixel.png)');
    expect(page.querySelector('img')).toBeNull();
    expect(page.textContent).toContain('screenshot of the error');
  });

  it('shows an attached picture where it was placed, found by its name', () => {
    const asked: string[] = [];
    const { container } = render(
      <Markdown
        text={
          'Before\n\n![my shot.png](attachment:my%20shot.png)\n\n![gone.png](attachment:gone.png)'
        }
        renderPicture={(fileName) => {
          asked.push(fileName);
          return fileName === 'my shot.png' ? <img alt="the picture" src="blob:1" /> : null;
        }}
      />,
    );
    expect(asked).toEqual(['my shot.png', 'gone.png']);
    expect(screen.getByAltText('the picture')).toBeTruthy();
    // No such file: its name in brackets instead.
    expect(container.textContent).toContain('[gone.png]');
  });

  it('keeps a shown picture when the text renders again', () => {
    const text = '![a.png](attachment:a.png)';
    const { rerender } = render(
      <Markdown text={text} renderPicture={() => <img alt="a.png" src="blob:1" />} />,
    );
    const shown = screen.getByAltText('a.png');
    // A new function each time, as the page passes one.
    rerender(<Markdown text={text} renderPicture={() => <img alt="a.png" src="blob:1" />} />);
    expect(screen.getByAltText('a.png')).toBe(shown);
  });

  it('shows only the name of an attached picture when the page has no pictures to show', () => {
    const page = renderMarkdown('![a.png](attachment:a.png) and [a link](attachment:a.png)');
    expect(page.querySelector('img')).toBeNull();
    expect(page.querySelector('a')).toBeNull();
    expect(page.textContent).toBe('[a.png] and a link');
  });
});
