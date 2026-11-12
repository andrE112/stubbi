import { useEffect } from 'react';
import { useRevalidator } from 'react-router';
import { listenForUpdates } from '../api/liveUpdates.ts';

// Several events often arrive together: a reply means "the ticket changed" and, a moment
// later, "you have a notification". Waiting this long collects them into one reload.
const RELOAD_DELAY_MS = 300;

/**
 * Keeps the page up to date without reloading it (F-14, ADR-009). While someone is logged
 * in, it listens to the server's live stream; whenever the server says something changed,
 * it asks React Router to run the current page's loaders again ("revalidate"). So an open
 * ticket shows a new reply, a list shows a new ticket, and the bell's number goes up.
 *
 * `userId` is the logged-in person, or null to not listen (nobody logged in, or a
 * temporary password still has to be replaced). A different person means a new stream.
 */
export function useLiveUpdates(userId: number | null): void {
  // `revalidate` is the same function on every render, so the effect below only runs
  // again when the person changes.
  const { revalidate } = useRevalidator();

  useEffect(() => {
    if (userId === null) return;

    // Aborting the controller hangs up the stream: when the person logs out, or when
    // this component leaves the page.
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    function reloadSoon() {
      clearTimeout(timer);
      timer = setTimeout(() => void revalidate(), RELOAD_DELAY_MS);
    }

    // After a break in the connection events may have been missed: reload once, too.
    void listenForUpdates({ onEvent: reloadSoon, onReconnect: reloadSoon }, controller.signal);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [userId, revalidate]);
}
