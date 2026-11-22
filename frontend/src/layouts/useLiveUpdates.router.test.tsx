import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, redirect, RouterProvider, useFetcher } from 'react-router';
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

// A page with a form like "Take it": its action answers with a redirect to another page.
function Page() {
  useLiveUpdates(1);
  const fetcher = useFetcher();
  return (
    <fetcher.Form method="post">
      <button type="submit">Take it</button>
    </fetcher.Form>
  );
}

it('a live update during a form submission does not swallow its redirect', async () => {
  // The action waits until the test lets it finish.
  let finishAction: () => void = () => {};
  const actionDone = new Promise<void>((resolve) => {
    finishAction = resolve;
  });
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Page />,
        loader: () => null,
        action: async () => {
          await actionDone;
          return redirect('/taken');
        },
      },
      { path: '/taken', element: <h1>The ticket</h1> },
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
});
