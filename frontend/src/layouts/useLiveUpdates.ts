import { useContext, useEffect, useRef } from 'react';
import { UNSAFE_DataRouterContext, useLocation, useRevalidator } from 'react-router';
import { listenForUpdates } from '../api/liveUpdates.ts';
import type { LiveEvent } from '../api/liveUpdates.ts';

// Several events often arrive together: a reply means "the ticket changed" and, a moment
// later, "you have a notification". The first one starts this wait, and everything that
// arrives during it is covered by the one reload at its end.
const RELOAD_DELAY_MS = 300;

/**
 * Does this event change anything the page at `pathname` shows? A notification always
 * does (the bell is on every page). A changed ticket only matters where tickets are
 * shown: on the dashboard, on the ticket list and on that ticket's own page. Without this
 * check, every change to any ticket would make every Support user's browser load its page
 * again, whatever they are looking at.
 */
export function concernsPage(event: LiveEvent, pathname: string): boolean {
  if (event.type === 'notification') return true;
  return pathname === '/' || pathname === '/tickets' || pathname === `/tickets/${event.ticketId}`;
}

/**
 * Keeps the page up to date without reloading it (F-14, ADR-009). While someone is logged
 * in, it listens to the server's live stream; whenever the server says something changed
 * that this page shows, it asks React Router to run the page's loaders again
 * ("revalidate"). So an open ticket shows a new reply, the list a new ticket, and the
 * bell's number goes up.
 *
 * It only listens while the tab is visible. A hidden tab needs no updates, and each open
 * stream uses one of the few connections a browser allows to one site (six, with
 * HTTP/1.1): streams in background tabs would leave none for the tab in front. Coming
 * back to a tab reconnects and loads its data once, to catch up.
 *
 * `userId` is the logged-in person, or null to not listen (nobody logged in, or a
 * temporary password still has to be replaced). A different person means a new stream.
 */
export function useLiveUpdates(userId: number | null): void {
  // `revalidate` is the same function on every render, so the effect below only runs
  // again when the person changes.
  const { revalidate } = useRevalidator();

  // The address of the page shown right now, for concernsPage(). It is kept in a ref (a
  // box whose content can change without the effect below starting over), and updated
  // after every render.
  const { pathname } = useLocation();
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  // Is a form being sent or a page being opened right now? Then the reload has to wait.
  // React Router drops the redirect of a form (like "Take it", which opens the ticket)
  // when a reload starts while the form is still on its way: the person would click and
  // nothing would open. After a form, React Router loads the page's data again anyway,
  // so the waiting reload only has to come after it. A long upload postpones live updates
  // the same way: they show right after it.
  //
  // The router's own state is read at the moment of the reload. React's copy of it
  // (useNavigation, useFetchers) is updated only after the next render, which can be a
  // moment too late. React Router hands out its router only through this context, named
  // UNSAFE_ because it is not part of its stable API; useLiveUpdates.router.test.tsx
  // fails if an update of React Router changes it.
  const router = useContext(UNSAFE_DataRouterContext)?.router;

  useEffect(() => {
    if (userId === null) return;

    // Aborting a controller hangs up its stream.
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function reloadSoon() {
      // A reload is already on its way: it will show this change too.
      if (timer !== undefined) return;
      timer = setTimeout(reloadWhenIdle, RELOAD_DELAY_MS);
    }

    // Is a form being sent or a page being opened (see above)?
    function busy(): boolean {
      if (!router) return false;
      const { navigation, fetchers } = router.state;
      return (
        navigation.state !== 'idle' ||
        [...fetchers.values()].some((fetcher) => fetcher.state !== 'idle')
      );
    }

    function reloadWhenIdle() {
      // Still busy: look again a little later.
      if (busy()) {
        timer = setTimeout(reloadWhenIdle, RELOAD_DELAY_MS);
        return;
      }
      timer = undefined;
      void revalidate();
    }

    function listen() {
      controller = new AbortController();
      void listenForUpdates(
        {
          onEvent: (event) => {
            if (concernsPage(event, pathnameRef.current)) reloadSoon();
          },
          // After a break in the connection events may have been missed: reload once.
          onReconnect: reloadSoon,
        },
        controller.signal,
      );
    }

    function hangUp() {
      controller?.abort();
      controller = null;
    }

    // The browser fires "visibilitychange" when the tab is switched to or away from.
    function handleVisibilityChange() {
      if (document.hidden) {
        hangUp();
      } else if (!controller) {
        listen();
        // Whatever happened while the tab was in the background.
        reloadSoon();
      }
    }

    if (!document.hidden) listen();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      hangUp();
      clearTimeout(timer);
    };
  }, [userId, revalidate, router]);
}
