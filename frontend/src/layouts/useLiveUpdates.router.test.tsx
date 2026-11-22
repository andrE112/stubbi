import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, Outlet, redirect, RouterProvider, useFetcher } from 'react-router';
import type { LiveEvent } from '../api/liveUpdates.ts';
import { useLiveUpdates } from './useLiveUpdates.ts';

// The live stream is replaced by a stand-in, so the test decides when an event arrives.
let sendEvent: (event: LiveEvent) => void = () => {};
vi.mock('../api/liveUpdates.ts', () => ({
  listenForUpdates: (listeners: { onEvent: (event: LiveEvent) => void }) => {
    sendEvent = listeners.onEvent;
    return new Promise(() => {});
  },
}));

afterEach(cleanup);

// The hook sits in the layout, like in the app, so it keeps listening on the next page.
function Layout() {
  useLiveUpdates(1);
  return <Outlet />;
}

// A page with a form like "Take it": its action answers with a redirect to another page.
function Page() {
  const fetcher = useFetcher();
  return (
    <fetcher.Form method="post">
      <button type="submit">Take it</button>
    </fetcher.Form>
  );
}

it('a live update during a form submission does not swallow its redirect, and reloads after it', async () => {
  // The action waits until the test lets it finish.
  let finishAction: () => void = () => {};
  const actionDone = new Promise<void>((resolve) => {
    finishAction = resolve;
  });
  const takenLoader = vi.fn(() => null);
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Layout />,
        children: [
          {
            index: true,
            element: <Page />,
            action: async () => {
              await actionDone;
              return redirect('/taken');
            },
          },
          { path: 'taken', element: <h1>The ticket</h1>, loader: takenLoader },
        ],
      },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);

  fireEvent.click(await screen.findByRole('button', { name: 'Take it' }));
  // While the action runs, something changes on the page (another ticket, or this one).
  sendEvent({ type: 'ticket.changed', ticketId: 1 });
  // Longer than the hook waits before it reloads.
  await new Promise((resolve) => setTimeout(resolve, 400));
  finishAction();

  expect(await screen.findByRole('heading', { name: 'The ticket' })).toBeTruthy();
  expect(takenLoader).toHaveBeenCalledTimes(1);
  // The reload that waited comes once the form is done: the new page loads again.
  await waitFor(() => expect(takenLoader).toHaveBeenCalledTimes(2));
});
