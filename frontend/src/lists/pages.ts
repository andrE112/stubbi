import { MAX_PAGE_SIZE } from '@stubbi/shared';
import type { Page } from '@stubbi/shared';

/**
 * Lists that grow while you scroll ("infinite scrolling"): the address says how many pages
 * are shown (`/tickets?pages=3`), and the route's loader loads that many at once. Because
 * the number lives in the address like the filters, a reload keeps your place, and when
 * the data is loaded again (a live update, "Mark all as read") every row shown is fresh.
 * `LoadMore` (components/LoadMore) adds a page to the address when you near the end.
 */
export const PAGES_PARAM = 'pages';

/** More than this many pages are never loaded at once (the ticket search stops at 1,000). */
export const MAX_PAGES = 50;

/** How many pages the address asks for: 1 when `pages` is missing or makes no sense. */
export function readPageCount(params: URLSearchParams): number {
  const value = Number(params.get(PAGES_PARAM));
  return Number.isInteger(value) && value > 1 ? Math.min(value, MAX_PAGES) : 1;
}

/**
 * Loads the first `pages` pages of a list as one: `pages × pageSize` items, asked from the
 * API in as few requests as it allows (at most 100 items each, sent at the same time). The
 * answer looks like one big page; anything else in it (e.g. the unread count of the
 * notifications) comes from the first request.
 */
export async function loadPages<P extends Page<unknown>>(
  pages: number,
  pageSize: number,
  fetchPage: (page: number, pageSize: number) => Promise<P>,
): Promise<P> {
  const wanted = pages * pageSize;
  const size = Math.min(wanted, MAX_PAGE_SIZE);
  const requests = Math.ceil(wanted / size);
  const results = await Promise.all(
    Array.from({ length: requests }, (_, index) => fetchPage(index + 1, size)),
  );
  const items = results.flatMap((result) => result.items).slice(0, wanted);
  return { ...results[0]!, page: 1, pageSize: wanted, items: items as P['items'] };
}
