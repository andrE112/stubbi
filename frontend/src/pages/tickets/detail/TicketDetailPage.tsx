import { useState } from 'react';
import { Link, useLoaderData } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import type { Category, TicketDetail, TicketTransitionOption, UserOption } from '@stubbi/shared';
import { listCategories } from '../../../api/categories.ts';
import { getTicket } from '../../../api/tickets.ts';
import { listUserOptions } from '../../../api/users.ts';
import { requireUser } from '../../../auth/guards.ts';
import { Button } from '../../../components/Button/Button.tsx';
import { TicketPriorityBadge } from '../../../components/TicketPriorityBadge/TicketPriorityBadge.tsx';
import { TicketStatusBadge } from '../../../components/TicketStatusBadge/TicketStatusBadge.tsx';
import { formatDateTime } from '../../../tickets/format.ts';
import { CLOSE_REASON_LABELS, transitionLabel } from '../../../tickets/labels.ts';
import { AssignControl } from './AssignControl.tsx';
import { DeleteTicketDialog } from './DeleteTicketDialog.tsx';
import { EditTicketDialog } from './EditTicketDialog.tsx';
import { StatusChangeDialog } from './StatusChangeDialog.tsx';
import { TicketHistory } from './TicketHistory.tsx';
import styles from './TicketDetailPage.module.scss';

type TicketLoaderData = {
  ticket: TicketDetail;
  /** The people the ticket can be assigned to. Empty unless `actions.canAssign`. */
  assignees: UserOption[];
  /** The active categories. Empty unless `actions.canEditPriorityAndCategory`. */
  categories: Category[];
  currentUserId: number;
};

// Every logged-in role may open this page; the API answers 404 for a ticket the person
// may not see. The page needs the Support/Admin list and the categories only for the
// buttons that use them, so they are fetched only when `actions` says those buttons exist.
export async function ticketLoader({
  request,
  params,
}: LoaderFunctionArgs): Promise<TicketLoaderData> {
  const user = await requireUser(request);

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Response('Not Found', { status: 404, statusText: 'Not Found' });
  }

  const ticket = await getTicket(id);
  const [assignees, categories] = await Promise.all([
    ticket.actions.canAssign ? listUserOptions(['SUPPORT', 'ADMIN']) : [],
    ticket.actions.canEditPriorityAndCategory ? listCategories() : [],
  ]);
  return { ticket, assignees, categories, currentUserId: user.id };
}

// Which dialog is open, if any. A "union type": the value is exactly one of these shapes,
// and `kind` tells which. null means no dialog.
type OpenDialog =
  | { kind: 'status'; transition: TicketTransitionOption }
  | { kind: 'edit' }
  | { kind: 'delete' }
  | null;

export function TicketDetailPage() {
  const { ticket, assignees, categories, currentUserId } = useLoaderData<typeof ticketLoader>();
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);
  const { actions } = ticket;

  function closeDialog() {
    setOpenDialog(null);
  }

  return (
    <div className={styles.page}>
      <p className={styles.back}>
        <Link to="/tickets">Back to the tickets</Link>
      </p>

      <header className={styles.header}>
        <h1 className={styles.title}>
          <span className={styles.number}>{`#${ticket.id}`}</span> {ticket.title}
        </h1>
        <TicketStatusBadge status={ticket.status} />
      </header>

      {/* Every button comes from `actions`, which the API works out from its rules for
          this person and this ticket. The page never decides what is allowed itself. */}
      <div className={styles.actions} role="group" aria-label="Ticket actions">
        {(actions.canEditText || actions.canEditPriorityAndCategory) && (
          <Button variant="secondary" onClick={() => setOpenDialog({ kind: 'edit' })}>
            Edit ticket
          </Button>
        )}
        {actions.transitions.map((transition) => (
          <Button key={transition.to} onClick={() => setOpenDialog({ kind: 'status', transition })}>
            {transitionLabel(ticket.status, transition)}
          </Button>
        ))}
        {actions.canDelete && (
          <Button variant="secondary" onClick={() => setOpenDialog({ kind: 'delete' })}>
            Delete
          </Button>
        )}
      </div>

      {/* A description list (<dl>) pairs a term with its value, and screen readers
          announce that pairing. */}
      <dl className={styles.details}>
        <dt>Requester</dt>
        <dd>{ticket.requester.fullName}</dd>
        <dt>Created by</dt>
        <dd>{ticket.createdBy.fullName}</dd>
        <dt>Assignee</dt>
        <dd>{ticket.assignee ? ticket.assignee.fullName : 'Unassigned'}</dd>
        <dt>Category</dt>
        <dd>{ticket.category.name}</dd>
        <dt>Priority</dt>
        <dd>
          <TicketPriorityBadge priority={ticket.priority} />
        </dd>
        <dt>Created</dt>
        <dd>{formatDateTime(ticket.createdAt)}</dd>
        <dt>Last updated</dt>
        <dd>{formatDateTime(ticket.updatedAt)}</dd>
        {ticket.resolvedAt && (
          <>
            <dt>Resolved</dt>
            <dd>{formatDateTime(ticket.resolvedAt)}</dd>
          </>
        )}
        {ticket.closedAt && (
          <>
            <dt>Closed</dt>
            <dd>{formatDateTime(ticket.closedAt)}</dd>
          </>
        )}
        {ticket.closeReason && (
          <>
            <dt>Close reason</dt>
            <dd>{CLOSE_REASON_LABELS[ticket.closeReason]}</dd>
          </>
        )}
      </dl>

      {actions.canAssign && (
        <AssignControl
          key={ticket.assignee?.id ?? 'none'}
          ticket={ticket}
          assignees={assignees}
          currentUserId={currentUserId}
        />
      )}

      <section aria-labelledby="description-heading">
        <h2 id="description-heading">Description</h2>
        <p className={styles.description}>{ticket.description}</p>
      </section>

      <TicketHistory events={ticket.events} />

      {/* A dialog only exists while it is open, so each opening starts from scratch. */}
      {openDialog?.kind === 'status' && (
        <StatusChangeDialog
          key={openDialog.transition.to}
          from={ticket.status}
          transition={openDialog.transition}
          onClose={closeDialog}
        />
      )}
      {openDialog?.kind === 'edit' && (
        <EditTicketDialog ticket={ticket} categories={categories} onClose={closeDialog} />
      )}
      {openDialog?.kind === 'delete' && (
        <DeleteTicketDialog ticket={ticket} onClose={closeDialog} />
      )}
    </div>
  );
}
