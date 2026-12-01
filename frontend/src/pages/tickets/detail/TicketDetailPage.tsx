import { useState } from 'react';
import { Link, useLoaderData, useSearchParams } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { AUTO_CLOSE_AFTER_DAYS } from '@stubbi/shared';
import type {
  Category,
  GroupOption,
  TicketDetail,
  TicketTransitionOption,
  UserOption,
} from '@stubbi/shared';
import { listCategories } from '../../../api/categories.ts';
import { listGroupOptions } from '../../../api/groups.ts';
import { getTicket } from '../../../api/tickets.ts';
import { listUserOptions } from '../../../api/users.ts';
import { requireUser } from '../../../auth/guards.ts';
import { Button } from '../../../components/Button/Button.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Icon } from '../../../components/Icon/Icon.tsx';
import { TicketPriorityBadge } from '../../../components/TicketPriorityBadge/TicketPriorityBadge.tsx';
import { TicketStatusBadge } from '../../../components/TicketStatusBadge/TicketStatusBadge.tsx';
import { formatDate, formatDateTime } from '../../../tickets/format.ts';
import { AssigneeNames } from '../../../components/UserName/AssigneeNames.tsx';
import { UserName } from '../../../components/UserName/UserName.tsx';
import { CLOSE_REASON_LABELS, transitionLabel } from '../../../tickets/labels.ts';
import { mentionCandidates } from '../../../tickets/mentionCandidates.ts';
import { isPictureAttachment } from '../../../tickets/pictures.ts';
import { AssignControl } from './AssignControl.tsx';
import { CommentForm } from './CommentForm.tsx';
import { DeleteTicketDialog } from './DeleteTicketDialog.tsx';
import { EditTicketDialog } from './EditTicketDialog.tsx';
import { StatusChangeDialog } from './StatusChangeDialog.tsx';
import { TicketFiles } from './TicketFiles.tsx';
import { TicketPictures, TicketText } from './TicketPictures.tsx';
import { TicketTimeline } from './TicketTimeline.tsx';
import { SlaDeadlines } from './SlaDeadlines.tsx';
import { TicketRating } from './TicketRating.tsx';
import { TakeTicketButton } from './TakeTicketButton.tsx';
import { MoreActions } from './MoreActions.tsx';
import type { MoreAction } from './MoreActions.tsx';
import styles from './TicketDetailPage.module.scss';

type TicketLoaderData = {
  ticket: TicketDetail;
  /** The people the ticket can be assigned to. Empty unless `actions.canAssign`. */
  assignableUsers: UserOption[];
  /** The active categories. Empty unless `actions.canEditPriorityAndCategory`. */
  categories: Category[];
  /** The active groups: for everyone, since anyone may @-mention a group. */
  groupOptions: GroupOption[];
  currentUserId: number;
};

// Every logged-in role may open this page; the API answers 404 for a ticket the person
// may not see. The page needs the Support/Admin list and the categories only for the
// buttons that use them, so they are fetched only when `actions` says those buttons exist.
// The groups are needed by everyone: they can be @-mentioned (and assigned, by staff).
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
  const [assignableUsers, categories, groupOptions] = await Promise.all([
    ticket.actions.canAssign ? listUserOptions(['SUPPORT', 'ADMIN']) : [],
    ticket.actions.canEditPriorityAndCategory ? listCategories() : [],
    listGroupOptions(),
  ]);
  return { ticket, assignableUsers, categories, groupOptions, currentUserId: user.id };
}

/** The day a resolved ticket closes by itself, unless the requester reopens it first. */
function autoCloseDate(resolvedAt: string): string {
  const days = AUTO_CLOSE_AFTER_DAYS * 24 * 60 * 60 * 1000;
  return formatDate(new Date(Date.parse(resolvedAt) + days).toISOString());
}

// Which dialog is open, if any. A "union type": the value is exactly one of these shapes,
// and `kind` tells which. null means no dialog.
type OpenDialog =
  | { kind: 'status'; transition: TicketTransitionOption }
  | { kind: 'edit' }
  | { kind: 'delete' }
  | null;

export function TicketDetailPage() {
  const { ticket, assignableUsers, categories, groupOptions, currentUserId } =
    useLoaderData<typeof ticketLoader>();
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);
  const { actions } = ticket;
  // The new ticket page sends the person here with ?attachmentError=1 when the ticket was
  // created but its files could not be uploaded (newTicketAction.ts). The notice goes
  // away once the ticket has files.
  const [searchParams] = useSearchParams();
  const attachmentFailed =
    searchParams.get('attachmentError') === '1' && ticket.attachments.length === 0;
  const autoClosesOn =
    ticket.status === 'RESOLVED' && ticket.resolvedAt ? autoCloseDate(ticket.resolvedAt) : null;
  // Who can be @-mentioned in a comment or a status note, and in an internal note (which
  // the requester can't read, so they are left out there).
  const candidates = mentionCandidates(ticket, currentUserId, groupOptions, false);
  const internalCandidates = mentionCandidates(ticket, currentUserId, groupOptions, true);
  // Every picture, in the order the page shows them: the ticket's own (with the
  // description), then each comment's. The viewer's arrows go through them in this order.
  const pictures = [
    ...ticket.attachments,
    ...ticket.comments.flatMap((comment) => comment.attachments),
  ].filter(isPictureAttachment);

  function closeDialog() {
    setOpenDialog(null);
  }

  // The status changes as buttons in the row, except closing without a solution (which
  // needs a reason): that one waits in the "…" menu with Delete (ADR-011). Resolving, and
  // the requester's "Confirm solved", are the main next step, so they are the primary button.
  const rowTransitions = actions.transitions.filter(
    (transition) => !transition.closeReasonRequired,
  );
  const moreActions: MoreAction[] = [
    ...actions.transitions
      .filter((transition) => transition.closeReasonRequired)
      .map((transition) => ({
        label: transitionLabel(ticket.status, transition),
        onSelect: () => setOpenDialog({ kind: 'status', transition }),
      })),
    ...(actions.canDelete
      ? [{ label: 'Delete', danger: true, onSelect: () => setOpenDialog({ kind: 'delete' }) }]
      : []),
  ];

  return (
    <div className={styles.page}>
      <Link to="/tickets" className={styles.back}>
        <Icon name="chevronLeft" size="sm" />
        Back to the tickets
      </Link>

      <header className={styles.header}>
        <div className={styles.headline}>
          <h1 className={styles.title}>
            <span className={styles.number}>{`#${ticket.id}`}</span> {ticket.title}
          </h1>
          <p className={styles.summary}>
            <TicketStatusBadge status={ticket.status} />
            <TicketPriorityBadge priority={ticket.priority} />
            <span>{ticket.category.name}</span>
          </p>
        </div>

        {/* Every button comes from `actions`, which the API works out from its rules for
            this person and this ticket. The page never decides what is allowed itself. */}
        <div className={styles.actions} role="group" aria-label="Ticket actions">
          {/* F-24: nobody has taken the ticket yet (it may be waiting in a team's queue). */}
          {actions.canTake && <TakeTicketButton />}
          {(actions.canEditText || actions.canEditPriorityAndCategory) && (
            <Button variant="secondary" onClick={() => setOpenDialog({ kind: 'edit' })}>
              <Icon name="edit" size="sm" />
              Edit ticket
            </Button>
          )}
          {rowTransitions.map((transition) => (
            <Button
              key={transition.to}
              variant={
                transition.to === 'RESOLVED' || transition.to === 'CLOSED' ? 'primary' : 'secondary'
              }
              onClick={() => setOpenDialog({ kind: 'status', transition })}
            >
              {transitionLabel(ticket.status, transition)}
            </Button>
          ))}
          {moreActions.length > 0 && <MoreActions actions={moreActions} />}
        </div>
      </header>

      {/* Support and Admin get the assignees as a bar right under the title, so taking the
          ticket or handing it on is one of the first things they see. Everyone else finds
          them in the details. */}
      {actions.canAssign && (
        <AssignControl
          // A new list of assignees or groups builds a fresh control, with the dropdown closed.
          key={`${ticket.assignees.map((person) => person.id).join(',')}|${ticket.groups
            .map((group) => group.id)
            .join(',')}`}
          ticket={ticket}
          assignableUsers={assignableUsers}
          assignableGroups={groupOptions}
          currentUserId={currentUserId}
        />
      )}

      {attachmentFailed && (
        <FormError>
          The ticket was created, but its files could not be attached. You can add them on this
          page.
        </FormError>
      )}

      {/* Two columns from 1100 px (ADR-011): the facts on the right, the conversation on the
          left. The facts come first in the page's order, so on a narrow screen (one column)
          and for a screen reader they are read before the conversation. */}
      <div className={styles.columns}>
        <aside className={styles.side} aria-label="Ticket details">
          <section className={styles.card} aria-labelledby="details-heading">
            <h2 id="details-heading" className={styles.cardHeading}>
              Details
            </h2>
            {/* A description list (<dl>) pairs a term with its value, and screen readers
                announce that pairing. */}
            <dl className={styles.details}>
              <dt>Requester</dt>
              <dd>
                <UserName user={ticket.requester} />
              </dd>
              <dt>Created by</dt>
              <dd>
                <UserName user={ticket.createdBy} />
              </dd>
              {/* Staff see (and change) the assignees in the bar under the title. */}
              {!actions.canAssign && (
                <>
                  <dt>Assignees</dt>
                  <dd>
                    <AssigneeNames assignees={ticket.assignees} groups={ticket.groups} />
                  </dd>
                </>
              )}
              <dt>Category</dt>
              <dd>{ticket.category.name}</dd>
              <dt>Priority</dt>
              <dd>
                <TicketPriorityBadge priority={ticket.priority} />
              </dd>
              <dt>Created</dt>
              <dd>{formatDateTime(ticket.createdAt)}</dd>
              {/* The SLA deadlines (F-18): only Support and Admin get them from the API. */}
              {ticket.sla && <SlaDeadlines ticket={ticket} sla={ticket.sla} />}
              <dt>Last updated</dt>
              <dd>{formatDateTime(ticket.updatedAt)}</dd>
              {ticket.resolvedAt && (
                <>
                  <dt>Resolved</dt>
                  <dd>{formatDateTime(ticket.resolvedAt)}</dd>
                </>
              )}
              {autoClosesOn && (
                <>
                  <dt>Closes automatically</dt>
                  <dd>{autoClosesOn}</dd>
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
          </section>
        </aside>

        <div className={styles.main}>
          {/* The satisfaction rating (F-23): the form for the requester, or the rating given. */}
          <TicketRating ticket={ticket} currentUserId={currentUserId} />

          {/* A new `key` for another ticket: the pictures of the one before are freed. */}
          <TicketPictures key={ticket.id} pictures={pictures}>
            <section aria-labelledby="description-heading" className={styles.section}>
              <h2 id="description-heading" className={styles.sectionHeading}>
                Description
              </h2>
              <TicketText
                text={ticket.description}
                attachments={ticket.attachments}
                className={styles.description}
              />
            </section>

            {(ticket.attachments.length > 0 || actions.canAttachToTicket) && (
              <TicketFiles
                ticketId={ticket.id}
                attachments={ticket.attachments}
                canAttach={actions.canAttachToTicket}
              />
            )}

            <TicketTimeline
              ticketId={ticket.id}
              events={ticket.events}
              comments={ticket.comments}
            />
          </TicketPictures>

          {/* The comment form, or why there is none. The API decides who may write what. */}
          {actions.canComment || actions.canAddInternalNote ? (
            <CommentForm
              canComment={actions.canComment}
              canAddInternalNote={actions.canAddInternalNote}
              replyReopens={
                ticket.status === 'WAITING_ON_REQUESTER' && ticket.requester.id === currentUserId
              }
              mentionCandidates={candidates}
              internalMentionCandidates={internalCandidates}
            />
          ) : ticket.status === 'RESOLVED' ? (
            <p className={styles.notice}>
              This ticket is resolved. Confirm the solution or reopen it with a comment.
              {autoClosesOn && ` Otherwise it closes automatically on ${autoClosesOn}.`}
            </p>
          ) : ticket.status === 'CLOSED' ? (
            <p className={styles.notice}>This ticket is closed.</p>
          ) : null}
        </div>
      </div>

      {/* A dialog only exists while it is open, so each opening starts from scratch. */}
      {openDialog?.kind === 'status' && (
        <StatusChangeDialog
          key={openDialog.transition.to}
          from={ticket.status}
          transition={openDialog.transition}
          mentionCandidates={candidates}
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
