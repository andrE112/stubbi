import { useEffect, useRef } from 'react';
import { useLocation, useNavigation, useSearchParams } from 'react-router';
import { MAX_PAGES, PAGES_PARAM, readPageCount } from '../../lists/pages.ts';
import { Button } from '../Button/Button.tsx';
import styles from './LoadMore.module.scss';

type LoadMoreProps = {
  /** How many items the list shows now. */
  shown: number;
  /** How many there are in all. */
  total: number;
  /** What the list holds, for "Showing 40 of 120 tickets". */
  noun: string;
};

/**
 * The end of a list that grows while you scroll (lists/pages.ts): when the end comes into
 * view, the next page loads by itself. For keyboard and screen-reader users, who don't
 * "scroll to the end", there is a *Load more* button that does the same, and a line that
 * says how many are shown (read out when it changes).
 */
export function LoadMore({ shown, total, noun }: LoadMoreProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const pages = readPageCount(searchParams);
  const loading = useLoadingMore();
  // At most MAX_PAGES pages are loaded; a list longer than that ends there.
  const hasMore = shown < total && pages < MAX_PAGES;

  // Asks for one more page: a new address, which loads the list again with it. `replace`
  // keeps the back button from stepping through every page; the page doesn't jump to the top.
  function loadMore() {
    const next = new URLSearchParams(searchParams);
    next.set(PAGES_PARAM, String(pages + 1));
    setSearchParams(next, { replace: true, preventScrollReset: true });
  }

  // Loading by itself goes on only while the list grows: if a page brought nothing new
  // (e.g. tickets were deleted meanwhile, so fewer came than `total` said), it stops there
  // instead of asking again and again; the button still works.
  const shownAtLastAutoLoad = useRef(-1);
  function autoLoad() {
    if (shown === shownAtLastAutoLoad.current) return;
    shownAtLastAutoLoad.current = shown;
    loadMore();
  }

  // The newest autoLoad, for the observer below (a ref, so it never uses an old address).
  const autoLoadRef = useRef(autoLoad);
  useEffect(() => {
    autoLoadRef.current = autoLoad;
  });

  // An IntersectionObserver tells when an element comes into view. The empty element at
  // the end of the list is watched; once it is less than a screen away, the next page loads.
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const end = endRef.current;
    // Old browsers (and the test environment) have no IntersectionObserver: the button
    // still works.
    if (!end || !hasMore || loading || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) autoLoadRef.current();
      },
      { rootMargin: '0px 0px 600px 0px' },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [hasMore, loading, pages]);

  // When the last page arrives the button goes away; if it had the focus, the line that
  // says how many are shown takes it, so the keyboard user isn't sent back to the top.
  const buttonFocused = useRef(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!hasMore && buttonFocused.current) {
      buttonFocused.current = false;
      statusRef.current?.focus();
    }
  }, [hasMore]);

  // A short list that fits on one page needs none of this.
  if (total === 0 || (!hasMore && pages === 1)) return null;

  return (
    <div className={styles.loadMore}>
      <p ref={statusRef} tabIndex={-1} className={styles.status} aria-live="polite">
        {shown < total ? `Showing ${shown} of ${total} ${noun}` : `All ${total} ${noun} shown`}
      </p>
      {hasMore && (
        <Button
          variant="secondary"
          disabled={loading}
          onClick={loadMore}
          onFocus={() => (buttonFocused.current = true)}
          onBlur={() => (buttonFocused.current = false)}
        >
          {loading ? 'Loading…' : 'Load more'}
        </Button>
      )}
      <div ref={endRef} aria-hidden="true" />
    </div>
  );
}

/**
 * True while the next page of this list is loading (not while a new filter or search
 * loads): the address being loaded is this page's, with more pages.
 */
export function useLoadingMore(): boolean {
  const navigation = useNavigation();
  const location = useLocation();
  if (navigation.state !== 'loading' || navigation.location.pathname !== location.pathname) {
    return false;
  }
  const now = readPageCount(new URLSearchParams(location.search));
  return readPageCount(new URLSearchParams(navigation.location.search)) > now;
}
