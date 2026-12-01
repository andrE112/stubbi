import { useSearchParams } from 'react-router';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import type { SortDefinition, SortOrder } from '@stubbi/shared';
import { nextSort } from '../components/Table/Table.tsx';
import { PAGES_PARAM } from './pages.ts';

// Sortable tables, the frontend half (docs/architecture.md §6 "Sortable tables"). The
// sort lives in the address (?sort=email&order=desc) like the filters, so a reload, the
// back button and a shared link show the same order. The list's columns and default come
// from its SortDefinition in shared/ (e.g. TICKET_SORT).
//
// To make a table sortable:
//   1. give the Table columns a `sortKey` (one of the definition's fields),
//   2. take `sort` and `onSort` from useUrlSort(DEFINITION) and pass them to the Table,
//   3. either send the sort to the API (readSort in the loader + sortForApi), or, for a
//      short list that is loaded whole, sort it on the page with sortRows and give the
//      route `shouldRevalidate: skipReloadOnSort`, so a new sort doesn't load it again.

/** The current sort: a column of the list and a direction. */
export type Sort<F extends string> = { key: F; order: SortOrder };

/** The sort in the address, or the list's default for anything missing or unknown. */
export function readSort<F extends string>(
  params: URLSearchParams,
  definition: SortDefinition<F>,
): Sort<F> {
  const key = definition.fields.find((field) => field === params.get('sort'));
  const order = params.get('order');
  return {
    key: key ?? definition.defaults.sort,
    order: order === 'asc' || order === 'desc' ? order : definition.defaults.order,
  };
}

/** Puts the sort into address parameters. The default is left out, which keeps it short. */
export function writeSort<F extends string>(
  params: URLSearchParams,
  sort: Sort<F>,
  definition: SortDefinition<F>,
): void {
  if (sort.key !== definition.defaults.sort) params.set('sort', sort.key);
  else params.delete('sort');
  if (sort.order !== definition.defaults.order) params.set('order', sort.order);
  else params.delete('order');
}

/** The sort for an API call: like the address, without what the API does anyway. */
export function sortForApi<F extends string>(
  sort: Sort<F>,
  definition: SortDefinition<F>,
): { sort?: F; order?: SortOrder } {
  return {
    sort: sort.key === definition.defaults.sort ? undefined : sort.key,
    order: sort.order === definition.defaults.order ? undefined : sort.order,
  };
}

/**
 * The page's current sort and what a click on a column heading does: sort by that column,
 * or turn the direction around if the list is sorted by it already (Table's nextSort).
 * The other parameters stay; the list starts again from the top (one page).
 */
export function useUrlSort<F extends string>(
  definition: SortDefinition<F>,
): { sort: Sort<F>; onSort: (key: string) => void } {
  const [searchParams, setSearchParams] = useSearchParams();
  const sort = readSort(searchParams, definition);

  function onSort(key: string) {
    const next = nextSort(sort, key);
    const field = definition.fields.find((candidate) => candidate === next.key);
    if (!field) return;
    const params = new URLSearchParams(searchParams);
    params.delete(PAGES_PARAM);
    writeSort(params, { key: field, order: next.order }, definition);
    setSearchParams(params);
  }

  return { sort, onSort };
}

// Compares text the way people expect in a list: "alpha" before "Bravo", "Item 2" before
// "Item 10". `undefined` means the browser's own language.
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * Sorts rows that are all on the page already (a short list the API sends whole).
 * `values` says, for each sortable column, what to compare: text or a number.
 */
export function sortRows<T, F extends string>(
  rows: T[],
  sort: Sort<F>,
  values: Record<F, (row: T) => string | number>,
): T[] {
  const valueOf = values[sort.key];
  // [...rows] copies the list first: sort() would otherwise change the loader's data.
  const sorted = [...rows].sort((a, b) => {
    const x = valueOf(a);
    const y = valueOf(b);
    return typeof x === 'number' && typeof y === 'number'
      ? x - y
      : collator.compare(String(x), String(y));
  });
  return sort.order === 'asc' ? sorted : sorted.reverse();
}

/**
 * For the route of a list that is sorted on the page (sortRows): React Router loads a
 * page's data again whenever its address changes, but when only `sort` or `order` changed
 * the rows are all there already. Used as the route's `shouldRevalidate`.
 */
export function skipReloadOnSort({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs): boolean {
  // After a form was sent (an action ran), the data may have changed: load it as usual.
  if (formMethod) return defaultShouldRevalidate;
  const withoutSort = (url: URL) => {
    const params = new URLSearchParams(url.search);
    params.delete('sort');
    params.delete('order');
    return `${url.pathname}?${params.toString()}`;
  };
  return withoutSort(currentUrl) === withoutSort(nextUrl) ? false : defaultShouldRevalidate;
}
