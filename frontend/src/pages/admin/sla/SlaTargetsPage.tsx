import { useFetcher, useLoaderData } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { TICKET_PRIORITIES, updateSlaTargetsRequestSchema } from '@stubbi/shared';
import type { SlaTarget, TicketPriority } from '@stubbi/shared';
import { ApiRequestError } from '../../../api/client.ts';
import { getSlaTargets, setSlaTargets } from '../../../api/sla.ts';
import { requireRole, requireUser } from '../../../auth/guards.ts';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { TicketPriorityBadge } from '../../../components/TicketPriorityBadge/TicketPriorityBadge.tsx';
import { PRIORITY_LABELS } from '../../../tickets/labels.ts';
import styles from './SlaTargetsPage.module.scss';

// The SLA targets (F-18): how long a ticket of each priority may take to the first
// response and to the solution. Admins only: requireRole sends everybody else to the
// "forbidden" page, and the API checks the role again.
export async function slaTargetsLoader({ request }: LoaderFunctionArgs): Promise<SlaTarget[]> {
  const user = await requireUser(request);
  requireRole(user, ['ADMIN']);
  return getSlaTargets();
}

/** What the action hands back to the form. */
export type SlaTargetsActionResult = {
  ok: boolean;
  /** Why the targets were not saved, in one sentence. */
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

// The field names, e.g. "URGENT-response".
const fieldName = (priority: TicketPriority, kind: 'response' | 'resolution') =>
  `${priority}-${kind}`;

/**
 * Saves the four targets. The form sends hours per field; they become minutes and are
 * checked with the same rules as the API, so a mistake is explained without a request.
 */
export async function slaTargetsAction({
  request,
}: ActionFunctionArgs): Promise<SlaTargetsActionResult> {
  const formData = await request.formData();
  const targets = TICKET_PRIORITIES.map((priority) => ({
    priority,
    responseMinutes: toMinutes(String(formData.get(fieldName(priority, 'response')) ?? '')),
    resolutionMinutes: toMinutes(String(formData.get(fieldName(priority, 'resolution')) ?? '')),
  }));

  const parsed = updateSlaTargetsRequestSchema.safeParse({ targets });
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    // The path is ["targets", index, field]: name the priority the problem is in.
    const index = issue.path[1];
    const priority = typeof index === 'number' ? TICKET_PRIORITIES[index] : undefined;
    const message =
      issue.code === 'invalid_type' ? 'Enter a number of hours in every field.' : issue.message;
    return { ok: false, error: priority ? `${PRIORITY_LABELS[priority]}: ${message}` : message };
  }

  try {
    await setSlaTargets(parsed.data);
    return { ok: true, error: null };
  } catch (error) {
    if (error instanceof ApiRequestError) return { ok: false, error: error.message };
    throw error;
  }
}

export function SlaTargetsPage() {
  const targets = useLoaderData<typeof slaTargetsLoader>();
  const fetcher = useFetcher<typeof slaTargetsAction>();
  const saving = fetcher.state !== 'idle';
  const result = fetcher.state === 'idle' ? fetcher.data : undefined;

  return (
    <div className={styles.page}>
      <h1>SLA targets</h1>
      <p className={styles.intro}>
        How long a ticket of each priority may take, counted from its creation on calendar time
        (nights and weekends count too). A ticket past a target shows as <strong>Overdue</strong> to
        Support and Admin. Changes apply to tickets created afterwards, and to tickets whose
        priority changes; existing tickets keep their deadlines.
      </p>

      {/* The key builds the fields afresh after a save, so they show what was saved. */}
      <fetcher.Form method="post" className={styles.card} key={JSON.stringify(targets)}>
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
                        // The field's name for screen readers: "Urgent: first response, hours".
                        aria-label={`${PRIORITY_LABELS[target.priority]}: ${kind === 'response' ? 'first response' : 'resolution'}, hours`}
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

        {result?.ok === false && result.error && <FormError>{result.error}</FormError>}
        <div>
          {/* A live region: a screen reader reads its text when it changes. It stays on the
              page while empty, because a region that appears together with its text is
              often not read out. */}
          <p role="status" className={styles.saved}>
            {result?.ok ? 'The targets were saved. New tickets get them from now on.' : ''}
          </p>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save targets'}
          </Button>
        </div>
      </fetcher.Form>
    </div>
  );
}
