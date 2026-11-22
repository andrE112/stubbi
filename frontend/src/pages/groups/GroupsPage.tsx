import { useEffect, useRef } from 'react';
import { useFetcher, useLoaderData } from 'react-router';
import { useFocusFirstError } from '../../forms/useFocusFirstError.ts';
import type { LoaderFunctionArgs } from 'react-router';
import type { Group, UserOption } from '@stubbi/shared';
import { listGroups } from '../../api/groups.ts';
import { listUserOptions } from '../../api/users.ts';
import { requireRole, requireUser } from '../../auth/guards.ts';
import { Button } from '../../components/Button/Button.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { GroupCard } from './GroupCard.tsx';
import type { groupsAction } from './groupsAction.ts';
import styles from './GroupsPage.module.scss';

type GroupsLoaderData = {
  groups: Group[];
  /** The active Support and Admin users, for the "Add a member" dropdowns. */
  staff: UserOption[];
  currentUserId: number;
  isAdmin: boolean;
};

// Support and Admin only (docs/vision-and-features.md §8): requireRole sends requesters
// to the "forbidden" page, and the API checks the role again anyway.
export async function groupsLoader({ request }: LoaderFunctionArgs): Promise<GroupsLoaderData> {
  const user = await requireUser(request);
  requireRole(user, ['SUPPORT', 'ADMIN']);
  // Both requests at once: neither needs the other's answer.
  const [groups, staff] = await Promise.all([listGroups(), listUserOptions(['SUPPORT', 'ADMIN'])]);
  return { groups, staff, currentUserId: user.id, isAdmin: user.role === 'ADMIN' };
}

/**
 * The Groups page (F-21): every group with its members and open requests to join. What
 * each person may do with a group comes from the group's `actions`, which the API works
 * out, so the page only shows buttons that will work.
 */
export function GroupsPage() {
  const { groups, staff, currentUserId, isAdmin } = useLoaderData<typeof groupsLoader>();

  return (
    <div className={styles.page}>
      <h1>Groups</h1>
      <p className={styles.intro}>
        Teams of Support and Admin users. A ticket can be assigned to a whole group, and a group can
        be @-mentioned.
      </p>

      {isAdmin && <NewGroupForm />}

      {groups.length === 0 ? (
        <p className={styles.empty}>There are no groups yet.</p>
      ) : (
        groups.map((group) => (
          <GroupCard key={group.id} group={group} staff={staff} currentUserId={currentUserId} />
        ))
      )}
    </div>
  );
}

/** The admin's form for a new group: just its name. */
function NewGroupForm() {
  // A fetcher sends the form to the page's action without leaving the page (see
  // CategoriesPage.tsx). Afterwards React Router loads the groups again by itself.
  const fetcher = useFetcher<typeof groupsAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';

  // Empties the text box once the group has been created.
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);
  useEffect(() => {
    if (result?.ok) formRef.current?.reset();
  }, [result]);

  return (
    <section className={styles.card} aria-labelledby="new-group-heading">
      <h2 id="new-group-heading" className={styles.cardHeading}>
        New group
      </h2>
      <fetcher.Form method="post" ref={formRef} noValidate>
        <input type="hidden" name="intent" value="create" />
        {result?.generalError && <FormError>{result.generalError}</FormError>}
        <TextField
          id="new-group-name"
          name="name"
          label="Name"
          autoComplete="off"
          error={result?.fieldErrors.name}
        />
        <Button type="submit" disabled={saving}>
          {saving ? 'Creating…' : 'Create group'}
        </Button>
      </fetcher.Form>
    </section>
  );
}
