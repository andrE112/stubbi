import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ArticleListItem } from '@stubbi/shared';
import { ArticleSuggestions } from '../pages/tickets/new/ArticleSuggestions.tsx';
import { ArticleLinkPicker, articleLink } from './ArticleLinkPicker.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const vpn: ArticleListItem = {
  id: 12,
  title: 'How to reset your VPN token',
  category: { id: 4, name: 'Network' },
  isPublished: true,
  isInternal: false,
  summary: 'Open the VPN app and click Reset.',
  updatedAt: '2026-11-15T09:00:00.000Z',
};

/** A fetch stand-in answering every article search with these articles. */
function stubSearch(items: ArticleListItem[]) {
  const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(Response.json({ items, page: 1, pageSize: 5, total: items.length })),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const askedFor = (fetchMock: ReturnType<typeof stubSearch>) =>
  fetchMock.mock.calls.map(([input]) => new URL(input, 'http://localhost').searchParams);

describe('ArticleSuggestions', () => {
  it('suggests published public articles for the title typed so far', async () => {
    const fetchMock = stubSearch([vpn]);
    render(<ArticleSuggestions title="vpn token" categoryId={4} />);

    const link = await screen.findByRole('link', { name: 'How to reset your VPN token' });
    expect(screen.getByRole('status', { name: 'Help articles' }).contains(link)).toBe(true);
    // A new tab, so nothing typed into the form is lost.
    expect(link.getAttribute('href')).toBe('/help/12');
    expect(link.getAttribute('target')).toBe('_blank');
    const [params] = askedFor(fetchMock);
    expect(params!.get('q')).toBe('vpn token');
    expect(params!.get('publishedOnly')).toBe('true');
    expect(params!.get('publicOnly')).toBe('true');
    expect(params!.get('preferCategoryId')).toBe('4');
    expect(params!.get('anyWord')).toBe('true');
    expect(params!.get('pageSize')).toBe('3');
  });

  it('asks nothing for a title shorter than three letters, and shows nothing without matches', async () => {
    const fetchMock = stubSearch([]);
    const { rerender } = render(<ArticleSuggestions title="vp" categoryId={undefined} />);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(fetchMock).not.toHaveBeenCalled();

    rerender(<ArticleSuggestions title="vpn" categoryId={undefined} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    // The live region stays on the page, empty, so later suggestions are read out.
    expect(screen.getByRole('status', { name: 'Help articles' }).textContent).toBe('');
  });
});

describe('ArticleLinkPicker', () => {
  it('finds articles and hands over a Markdown link to the chosen one', async () => {
    const fetchMock = stubSearch([vpn]);
    const onPick = vi.fn();
    render(<ArticleLinkPicker publicOnly onPick={onPick} onClose={vi.fn()} />);

    // The search box has the focus right away.
    const search = screen.getByLabelText(/^Link a help article/);
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: 'vpn' } });
    fireEvent.click(await screen.findByRole('button', { name: /How to reset your VPN token/ }));

    expect(onPick).toHaveBeenCalledWith('[How to reset your VPN token](/help/12)');
    expect(askedFor(fetchMock)[0]!.get('publicOnly')).toBe('true');
  });

  it('offers internal articles too for an internal note, and closes with Escape', () => {
    const fetchMock = stubSearch([]);
    const onClose = vi.fn();
    render(<ArticleLinkPicker publicOnly={false} onPick={vi.fn()} onClose={onClose} />);

    expect(screen.getByLabelText('Link a help article')).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText('Link a help article'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('articleLink', () => {
  it('escapes brackets in the title, so they cannot end the link early', () => {
    expect(articleLink({ id: 3, title: 'Error [E-41] on login' })).toBe(
      '[Error \\[E-41\\] on login](/help/3)',
    );
  });
});
