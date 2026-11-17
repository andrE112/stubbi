import { useEffect, useState } from 'react';
import type { ArticleListItem } from '@stubbi/shared';
import { listArticles } from '../api/articles.ts';
import type { ArticleFilters } from '../api/articles.ts';

// Waits this long after the last key press before searching, so typing "printer" sends
// one request instead of seven.
const DELAY_MS = 300;

/** Searches shorter than this find too much to be useful, so they find nothing. */
const MIN_LENGTH = 3;

/**
 * Searches the knowledge base while someone types (F-19): the articles matching `text`,
 * best first. Used for the suggestions on the New ticket form and for linking an article
 * in a reply. An empty list while nothing is typed, and if a search fails (a suggestion
 * is a help, not something to report an error about).
 *
 * `filters` must be a stable object (created outside the component, or with useMemo):
 * a new one each render would search again each render.
 */
export function useArticleSearch(
  text: string,
  filters: Omit<ArticleFilters, 'q'>,
): ArticleListItem[] {
  const [found, setFound] = useState<ArticleListItem[]>([]);
  const q = text.trim();

  useEffect(() => {
    if (q.length < MIN_LENGTH) return;
    // An AbortController cancels the request when a newer search replaces it, so an old,
    // slower answer can never overwrite a newer one.
    const controller = new AbortController();
    const timer = setTimeout(() => {
      listArticles({ ...filters, q }, controller.signal)
        .then((page) => setFound(page.items))
        .catch(() => {
          if (!controller.signal.aborted) setFound([]);
        });
    }, DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, filters]);

  // Too short to search: show nothing, whatever an earlier search found.
  return q.length < MIN_LENGTH ? [] : found;
}
