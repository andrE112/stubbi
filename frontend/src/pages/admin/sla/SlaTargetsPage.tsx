import { useFetcher, useLoaderData } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { TICKET_PRIORITIES, updateSlaTargetsRequestSchema } from '@stubbi/shared';
import type {
  Category,
  CategorySla,
  SlaTarget,
  TicketPriority,
  UpdateSlaTargetsRequest,
} from '@stubbi/shared';
import { ApiRequestError } from '../../../api/client.ts';
import { listCategories } from '../../../api/categories.ts';
import {
  getCategorySlaTargets,
  getSlaTargets,
  removeCategorySlaTargets,
  setCategorySlaTargets,
  setSlaTargets,
} from '../../../api/sla.ts';
import { requireRole, requireUser } from '../../../auth/guards.ts';
import { Badge } from '../../../components/Badge/Badge.tsx';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import { TicketPriorityBadge } from '../../../components/TicketPriorityBadge/TicketPriorityBadge.tsx';
import { PRIORITY_LABELS } from '../../../tickets/labels.ts';
import styles from './SlaTargetsPage.module.scss';

// The SLA targets (F-18): how long a ticket of each priority may take to the first
// response and to the solution. There is a default table, and a category can have its own
// table of the same shape (ADR-013). Admins only: requireRole sends everybody else to the
// "forbidden" page, and the API checks the role again.

export type SlaTargetsData = {
  /** The default table, Urgent first. */
  defaults: SlaTarget[];
  /** The categories with their own table, by name. */
  categoryTables: CategorySla[];
  /** Every category, for the "add times" choice. */
  categories: Category[];
};

export async function slaTargetsLoader({ request }: LoaderFunctionArgs): Promise<SlaTargetsData> {
  const user = await requireUser(request);
  requireRole(user, ['ADMIN']);
  const [defaults, categoryTables, categories] = await Promise.all([
    getSlaTargets(),
    getCategorySlaTargets(),
    listCategories({ includeInactive: true }),
  ]);
  return { defaults, categoryTables, categories };
}

/** What the action hands back to the form that was sent. */
export type SlaTargetsActionResult = {
  ok: boolean;
  /** Why nothing was saved, in one sentence. */
  error: string | null;
};

// The form shows hours, the API stores minutes. Quarter hours are the finest step offered.
const MINUTES_PER_HOUR = 60;

/** 90 minutes → "1.5". */
export function toHours(minutes: number): string {
  return String(Number((minutes / MINUTES_PER_HOUR).toFixed(2)));
}

/** "1.5" → 90 minutes; NaN for anything that is no number. */
export function toMinutes(hours: string): number {
  return hours.trim() === '' ? Number.NaN : Math.round(Number(hours) * MINUTES_PER_HOUR);
}

// The field names, e.g. "URGENT-response". Each table is its own form, so the names repeat.
const fieldName = (priority: TicketPriority, kind: 'response' | 'resolution') =>
  `${priority}-${kind}`;

/**
 * The four targets of a sent table, in minutes, checked with the same rules as the API, so
 * a mistake is explained without a request.
 */
function readTargets(
  formData: FormData,
): { targets: UpdateSlaTargetsRequest; error: null } | { targets: null; error: string } {
  const targets = TICKET_PRIORITIES.map((priority) => ({
    priority,
    responseMinutes: toMinutes(String(formData.get(fieldName(priority, 'response')) ?? '')),
    resolutionMinutes: toMinutes(String(formData.get(fieldName(priority, 'resolution')) ?? '')),
  }));

  const parsed = updateSlaTargetsRequestSchema.safeParse({ targets });
  if (parsed.success) return { targets: parsed.data, error: null };

  const issue = parsed.error.issues[0]!;
  // The path is ["targets", index, field]: name the priority the problem is in.
  const index = issue.path[1];
  const priority = typeof index === 'number' ? TICKET_PRIORITIES[index] : undefined;
  const message =
    issue.code === 'invalid_type' ? 'Enter a number of hours in every field.' : issue.message;
  return { targets: null, error: priority ? `${PRIORITY_LABELS[priority]}: ${message}` : message };
}

/**
 * One action for every form on the page. A hidden field in each form says what to do
 * (`intent`):
 * - `save-default`: the default table;
 * - `save-category`: a category's own table;
 * - `add-category`: a category gets its own table, a copy of the default one to start with;
 * - `use-default`: a category's own table is removed, it uses the default table again.
 */
export async function slaTargetsAction({
  request,
}: ActionFunctionArgs): Promise<SlaTargetsActionResult> {
  const formData = await request.formData();
  const intent = String(formData.get('intent') ?? 'save-default');
  const categoryId = Number(formData.get('categoryId'));

  try {
    if (intent === 'add-category') {
      if (!categoryId) return { ok: false, error: 'Choose a category.' };
      await setCategorySlaTargets(categoryId, { targets: await getSlaTargets() });
      return { ok: true, error: null };
    }
    if (intent === 'use-default') {
      await removeCategorySlaTargets(categoryId);
      return { ok: true, error: null };
    }

    const { targets, error } = readTargets(formData);
    if (!targets) return { ok: false, error };
    if (intent === 'save-category') await setCategorySlaTargets(categoryId, targets);
    else await setSlaTargets(targets);
    return { ok: true, error: null };
  } catch (error) {
    if (error instanceof ApiRequestError) return { ok: false, error: error.message };
    throw error;
  }
}

/**
 * The rows of one table: a priority and two number fields in hours. `labelStart` puts the
 * category in front of each field's name for screen readers ("Security, Urgent: first
 * response, hours"), so the fields of different tables are told apart.
 */
function TargetRows({ targets, labelStart }: { targets: SlaTarget[]; labelStart: string }) {
  return (
    <table className={styles.table}>
      <caption className={styles.caption}>Targets in hours (0.25 = 15 minutes)</caption>
      <thead>
        <tr>
          <th scope="col">Priority</th>
          <th scope="col">First response within</th>
          <th scope="col">Resolution within</th>
        </tr>
      </thead>
      <tbody>
        {targets.map((target) => (
          <tr key={target.priority}>
            <th scope="row">
              <TicketPriorityBadge priority={target.priority} />
            </th>
            {(['response', 'resolution'] as const).map((kind) => (
              <td key={kind}>
                <span className={styles.field}>
                  <input
                    name={fieldName(target.priority, kind)}
                    type="number"
                    min="0.25"
                    step="0.25"
                    required
                    aria-label={`${labelStart}${PRIORITY_LABELS[target.priority]}: ${kind === 'response' ? 'first response' : 'resolution'}, hours`}
                    defaultValue={toHours(
                      kind === 'response' ? target.responseMinutes : target.resolutionMinutes,
                    )}
                  />
                  <span aria-hidden="true">h</span>
                </span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * A live region: a screen reader reads its text when it changes. It stays on the page while
 * empty, because a region that appears together with its text is often not read out.
 */
function SavedMessage({ children }: { children: string }) {
  return (
    <p role="status" className={styles.saved}>
      {children}
    </p>
  );
}

/** The default table, for every category without its own. */
function DefaultTable({ targets }: { targets: SlaTarget[] }) {
  const fetcher = useFetcher<typeof slaTargetsAction>();
  const saving = fetcher.state !== 'idle';
  const result = fetcher.state === 'idle' ? fetcher.data : undefined;

  return (
    // The key builds the fields afresh after a save, so they show what was saved.
    <fetcher.Form method="post" className={styles.card} key={JSON.stringify(targets)}>
      <input type="hidden" name="intent" value="save-default" />
      <TargetRows targets={targets} labelStart="" />
      {result?.ok === false && result.error && <FormError>{result.error}</FormError>}
      <div>
        <SavedMessage>
          {result?.ok ? 'The targets were saved. New tickets get them from now on.' : ''}
        </SavedMessage>
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save targets'}
        </Button>
      </div>
    </fetcher.Form>
  );
}

/** A category's own table, with saving and going back to the default table. */
function CategoryTable({ entry }: { entry: CategorySla }) {
  // Two forms, so each has its own state: saving the times, and removing them.
  const save = useFetcher<typeof slaTargetsAction>();
  const remove = useFetcher<typeof slaTargetsAction>();
  const busy = save.state !== 'idle' || remove.state !== 'idle';
  const saved = save.state === 'idle' ? save.data : undefined;
  const removed = remove.state === 'idle' ? remove.data : undefined;
  const { category } = entry;
  const headingId = `sla-category-${category.id}`;
  const formId = `sla-category-form-${category.id}`;

  return (
    <section aria-labelledby={headingId} className={styles.card}>
      <h3 id={headingId} className={styles.categoryName}>
        {category.name}
        {!category.isActive && <Badge tone="neutral">Inactive</Badge>}
      </h3>
      <save.Form
        method="post"
        id={formId}
        className={styles.form}
        key={JSON.stringify(entry.targets)}
      >
        <input type="hidden" name="intent" value="save-category" />
        <input type="hidden" name="categoryId" value={category.id} />
        <TargetRows targets={entry.targets} labelStart={`${category.name}, `} />
        {saved?.ok === false && saved.error && <FormError>{saved.error}</FormError>}
        {removed?.ok === false && removed.error && <FormError>{removed.error}</FormError>}
        <SavedMessage>{saved?.ok ? `The times for ${category.name} were saved.` : ''}</SavedMessage>
      </save.Form>
      <div className={styles.buttons}>
        {/* `form` ties this button to the form above, so both buttons share one row. */}
        <Button
          type="submit"
          form={formId}
          disabled={busy}
          aria-label={`Save times for ${category.name}`}
        >
          Save times
        </Button>
        <remove.Form method="post">
          <input type="hidden" name="intent" value="use-default" />
          <input type="hidden" name="categoryId" value={category.id} />
          <Button
            type="submit"
            variant="secondary"
            disabled={busy}
            aria-label={`${category.name}: use the default times`}
          >
            Use the default times
          </Button>
        </remove.Form>
      </div>
    </section>
  );
}

/** Choosing a category that gets its own table; it starts as a copy of the default one. */
function AddCategoryTable({ choices }: { choices: Category[] }) {
  const fetcher = useFetcher<typeof slaTargetsAction>();
  const busy = fetcher.state !== 'idle';
  const result = fetcher.state === 'idle' ? fetcher.data : undefined;

  if (choices.length === 0) {
    return <p className={styles.intro}>Every active category has its own times.</p>;
  }
  return (
    <fetcher.Form method="post" className={`${styles.card} ${styles.add}`}>
      <input type="hidden" name="intent" value="add-category" />
      <Select id="sla-add-category" name="categoryId" label="Add times for a category" required>
        {choices.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </Select>
      <Button type="submit" disabled={busy}>
        Add times
      </Button>
      {result?.ok === false && result.error && <FormError>{result.error}</FormError>}
    </fetcher.Form>
  );
}

export function SlaTargetsPage() {
  const { defaults, categoryTables, categories } = useLoaderData<typeof slaTargetsLoader>();
  const withOwn = new Set(categoryTables.map((entry) => entry.category.id));
  // Only active categories can be chosen: deactivated ones get no new tickets.
  const choices = categories.filter((category) => category.isActive && !withOwn.has(category.id));

  return (
    <div className={styles.page}>
      <h1>SLA targets</h1>
      <p className={styles.intro}>
        How long a ticket may take, counted from its creation on calendar time (nights and weekends
        count too). A ticket past a target shows as <strong>Overdue</strong> to Support and Admin.
        Changes apply to tickets created afterwards, and to tickets whose priority or category
        changes; existing tickets keep their deadlines.
      </p>

      <section aria-labelledby="sla-default" className={styles.section}>
        <h2 id="sla-default" className={styles.heading}>
          Default times
        </h2>
        <p className={styles.intro}>For every category without its own times.</p>
        <DefaultTable targets={defaults} />
      </section>

      <h2 className={styles.heading}>Categories with their own times</h2>
      <p className={styles.intro}>
        A category that needs different times, for example faster ones for security incidents, can
        have its own table. Its tickets get these times instead of the default ones.
      </p>
      {categoryTables.length === 0 && (
        <p className={styles.intro}>No category has its own times yet.</p>
      )}
      {categoryTables.map((entry) => (
        <CategoryTable key={entry.category.id} entry={entry} />
      ))}
      <AddCategoryTable choices={choices} />
    </div>
  );
}
