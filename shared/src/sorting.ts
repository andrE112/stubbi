import { z } from 'zod';

// Sorting a list by a column (docs/architecture.md §6 "Sortable tables"). Every sortable
// list describes its columns once, here in shared/, so the API (which checks the query)
// and the page (which reads the address and marks the column heading) agree:
//
//   export const USER_SORT = defineSort(['name', 'email'], { sort: 'name', order: 'asc' });
//   const query = z.object({ ...sortQueryFields(USER_SORT) });   // in the API
//   const sort = readSort(params, USER_SORT);                    // in the page (frontend)

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

/** The columns a list can be sorted by, and the sort it has when nothing is asked for. */
export type SortDefinition<F extends string> = {
  fields: readonly [F, ...F[]];
  defaults: { sort: F; order: SortOrder };
};

/**
 * Describes how one list can be sorted. `const F` keeps the field names as exact types
 * ('name' | 'email' instead of just string), so a typo in a column is a type error.
 */
export function defineSort<const F extends string>(
  fields: readonly [F, ...F[]],
  defaults: { sort: NoInfer<F>; order: SortOrder },
): SortDefinition<F> {
  return { fields, defaults };
}

/**
 * The `sort` and `order` query fields for a list endpoint. Anything not in the list of
 * fields is refused with 400; left out, they take the list's default.
 */
export function sortQueryFields<F extends string>(definition: SortDefinition<F>) {
  return {
    sort: z.enum(definition.fields).default(definition.defaults.sort),
    order: z.enum(SORT_ORDERS).default(definition.defaults.order),
  };
}
