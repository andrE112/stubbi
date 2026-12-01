import { useEffect, useRef, useState } from 'react';
import { useFetcher, useLoaderData } from 'react-router';
import { useFocusFirstError } from '../../../forms/useFocusFirstError.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { CATEGORY_SORT } from '@stubbi/shared';
import type { Category, GroupOption } from '@stubbi/shared';
import { listCategories } from '../../../api/categories.ts';
import { listGroupOptions } from '../../../api/groups.ts';
import { getCategorySlaTargets } from '../../../api/sla.ts';
import { requireRole, requireUser } from '../../../auth/guards.ts';
import { Badge } from '../../../components/Badge/Badge.tsx';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Table } from '../../../components/Table/Table.tsx';
import type { TableColumn } from '../../../components/Table/Table.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { sortRows, useUrlSort } from '../../../lists/sorting.ts';
import type { categoriesAction } from './categoriesAction.ts';
import { EditCategoryDialog } from './EditCategoryDialog.tsx';
import { TeamSelect } from './TeamSelect.tsx';
import styles from './CategoriesPage.module.scss';

// Admin only, like the users page (docs/vision-and-features.md §8): requireRole sends
// everybody else to the "forbidden" page, and the API checks the role again anyway.
export async function categoriesLoader({ request }: LoaderFunctionArgs): Promise<{
  categories: Category[];
  teams: GroupOption[];
  ownSlaIds: number[];
}> {
  const user = await requireUser(request);
  requireRole(user, ['ADMIN']);
  const [categories, teams, slaTables] = await Promise.all([
    // includeInactive: an admin also needs to see the deactivated ones, to reactivate them.
    listCategories({ includeInactive: true }),
    // The active groups, as teams a category can send its new tickets to (F-24).
    listGroupOptions(),
    // Which categories have their own SLA times (ADR-013), for a small note by the name.
    getCategorySlaTargets(),
  ]);
  return { categories, teams, ownSlaIds: slaTables.map((entry) => entry.category.id) };
}

// The table's columns; Name and Status sort the list (fields of CATEGORY_SORT).
const COLUMNS: TableColumn[] = [
  { label: 'Name', sortKey: 'name' },
  { label: 'Status', sortKey: 'status' },
  { label: 'Team' },
  { label: 'Actions' },
];

export function CategoriesPage() {
  const { categories, teams, ownSlaIds } = useLoaderData<typeof categoriesLoader>();
  // The admin gets every category at once, so the page sorts them itself (lists/sorting.ts).
  const { sort, onSort } = useUrlSort(CATEGORY_SORT);
  const sortedCategories = sortRows(categories, sort, {
    name: (category) => category.name,
    // Ascending: active ones first, as the list reads "Active" before "Inactive".
    status: (category) => (category.isActive ? 0 : 1),
  });
  const [editing, setEditing] = useState<Category | null>(null);

  // One fetcher for the "add" form and one for the Deactivate / Reactivate buttons.
  // A fetcher sends a form to the route's action without leaving the page, and keeps
  // the action's answer in `fetcher.data`. After the action, React Router loads the
  // list again by itself, so a new category simply appears in the table.
  const addFetcher = useFetcher<typeof categoriesAction>();
  const toggleFetcher = useFetcher<typeof categoriesAction>();

  // Empties the text box once a category has been added. A ref points at the real DOM
  // element, here the form, so we can call its reset() method.
  const addFormRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (addFetcher.data?.ok) {
      addFormRef.current?.reset();
    }
  }, [addFetcher.data]);
  useFocusFirstError(addFormRef, addFetcher.data?.fieldErrors);

  function toggleActive(category: Category) {
    toggleFetcher.submit(
      { intent: 'set-active', id: String(category.id), isActive: String(!category.isActive) },
      { method: 'post' },
    );
  }

  return (
    <div className={styles.page}>
      <h1>Categories</h1>

      <section className={styles.addCard} aria-labelledby="add-category-heading">
        <h2 id="add-category-heading" className={styles.addHeading}>
          Add a category
        </h2>
        <addFetcher.Form method="post" ref={addFormRef} noValidate>
          <input type="hidden" name="intent" value="create" />
          {addFetcher.data?.generalError && <FormError>{addFetcher.data.generalError}</FormError>}
          <TextField
            id="new-category-name"
            name="name"
            label="Name"
            autoComplete="off"
            error={addFetcher.data?.fieldErrors.name}
          />
          <TeamSelect
            id="new-category-team"
            teams={teams}
            error={addFetcher.data?.fieldErrors.teamId}
          />
          <Button type="submit" disabled={addFetcher.state !== 'idle'}>
            {addFetcher.state !== 'idle' ? 'Adding…' : 'Add category'}
          </Button>
        </addFetcher.Form>
      </section>

      {toggleFetcher.data?.generalError && <FormError>{toggleFetcher.data.generalError}</FormError>}

      <Table
        caption="Categories"
        columns={COLUMNS}
        sort={sort}
        onSort={onSort}
        isEmpty={categories.length === 0}
        emptyMessage="There are no categories yet."
      >
        {sortedCategories.map((category) => (
          <tr key={category.id}>
            <td>
              <span className={styles.name}>
                {category.name}
                {ownSlaIds.includes(category.id) && (
                  <Badge tone="info" title="This category has its own SLA times (SLA page)">
                    Own SLA
                  </Badge>
                )}
              </span>
            </td>
            <td>
              <Badge tone={category.isActive ? 'success' : 'neutral'}>
                {category.isActive ? 'Active' : 'Inactive'}
              </Badge>
            </td>
            <td>{category.team?.name ?? '–'}</td>
            <td>
              <div className={styles.rowActions}>
                <Button
                  variant="secondary"
                  aria-label={`Edit ${category.name}`}
                  onClick={() => setEditing(category)}
                >
                  Edit
                </Button>
                <Button
                  variant="secondary"
                  aria-label={`${category.isActive ? 'Deactivate' : 'Reactivate'} ${category.name}`}
                  disabled={toggleFetcher.state !== 'idle'}
                  onClick={() => toggleActive(category)}
                >
                  {category.isActive ? 'Deactivate' : 'Reactivate'}
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </Table>

      {editing && (
        <EditCategoryDialog
          key={editing.id}
          category={editing}
          teams={teams}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
