import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLoaderData } from 'react-router';
import { LoadMore } from './LoadMore.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// A list page whose loader just says how many items it shows: 20 per page in the address
// (or always `stuckAt`, like a list that stopped growing).
function renderList(path: string, total: number, stuckAt?: number) {
  const router = createMemoryRouter(
    [
      {
        path: '/list',
        loader: ({ request }) => {
          const pages = Number(new URL(request.url).searchParams.get('pages')) || 1;
          return stuckAt ?? Math.min(pages * 20, total);
        },
        Component: function List() {
          const shown = useLoaderData<number>();
          return <LoadMore shown={shown} total={total} noun="tickets" />;
        },
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('LoadMore', () => {
  it('says how many are shown and loads one more page with the button', async () => {
    const router = renderList('/list?status=NEW', 45);

    expect(await screen.findByText('Showing 20 of 45 tickets')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    // The other parameters stay; the address now asks for two pages.
    await waitFor(() => expect(router.state.location.search).toBe('?status=NEW&pages=2'));
    expect(await screen.findByText('Showing 40 of 45 tickets')).toBeTruthy();
  });

  it('says when everything is shown and has no button then', async () => {
    renderList('/list?pages=3', 45);

    expect(await screen.findByText('All 45 tickets shown')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows nothing for a list that fits on one page', async () => {
    const { container } = render(<div />);
    renderList('/list', 12);
    await waitFor(() => expect(screen.queryByText(/Showing|shown/)).toBeNull());
    expect(container.textContent).toBe('');
  });

  // jsdom has no IntersectionObserver: a fake one that can be told "now it's in view".
  function fakeObserver() {
    const view = { reportInView: () => {} };
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          view.reportInView = () => callback([{ isIntersecting: true }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    return view;
  }

  it('loads the next page by itself when the end of the list comes into view', async () => {
    const view = fakeObserver();
    const router = renderList('/list', 45);

    await screen.findByText('Showing 20 of 45 tickets');
    act(() => view.reportInView());

    await waitFor(() => expect(router.state.location.search).toBe('?pages=2'));
  });

  it('stops loading by itself when a page brings nothing new', async () => {
    const view = fakeObserver();
    // The list says 45, but only 20 ever come (e.g. the others were deleted meanwhile).
    const router = renderList('/list', 45, 20);

    await screen.findByText('Showing 20 of 45 tickets');
    act(() => view.reportInView());
    await waitFor(() => expect(router.state.location.search).toBe('?pages=2'));
    await waitFor(() =>
      expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false),
    );

    // Still in view, still 20: no third page by itself.
    act(() => view.reportInView());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(router.state.location.search).toBe('?pages=2');
    // The button still asks for more.
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(router.state.location.search).toBe('?pages=3'));
  });
});
