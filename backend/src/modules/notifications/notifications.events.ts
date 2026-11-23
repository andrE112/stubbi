// Who is told about what (F-14, F-15; docs/vision-and-features.md "Notifications").
//
// The tickets module announces what happened on the event bus (lib/events.ts). The
// handlers here decide who should hear about it, write one Notification per person and
// send the emails. The rules:
//   - Nobody is told about what they did themselves.
//   - "Everyone on the ticket" is the requester plus everyone assigned, personally or
//     through a group (its members at this moment).
//   - An internal note never reaches a requester.
//   - One notification per person per event. A mention replaces the general one, since it
//     is the more specific news.
//   - Only active accounts are told. Emails go to those who left them switched on.
//   - Nobody is told about a ticket they may not open: someone who was assigned as Support
//     and is a requester now stays on the ticket's list, but hears nothing more about it.
import { AUTO_CLOSE_AFTER_DAYS, mentionTargets } from '@stubbi/shared';
import type { NotificationType, Role, TicketStatus } from '@stubbi/shared';
import { config } from '../../config.ts';
import { prisma } from '../../db.ts';
import { subscribe } from '../../lib/events.ts';
import type { AppEvents } from '../../lib/events.ts';
import { logger } from '../../lib/logger.ts';
import { sendEmail } from '../../lib/mailer.ts';
import { canSeeInternal, canView } from '../tickets/tickets.policy.ts';
import { sendToStaffAnd, sendToUsers } from './notifications.stream.ts';

let registered = false;

/** Starts listening to the ticket events. Called once when the app is built (app.ts). */
export function registerNotificationListeners(): void {
  // The tests build the app more than once; listening twice would double every message.
  if (registered) return;
  registered = true;
  subscribe('ticket.created', onTicketCreated);
  subscribe('ticket.assigned', onTicketAssigned);
  subscribe('ticket.commented', onTicketCommented);
  subscribe('ticket.statusChanged', onStatusChanged);
  // Live updates (ADR-009): whoever may see the ticket and has the app open is told that
  // it changed, so their page loads it again. Support and Admin see every ticket; of the
  // requesters only the one it belongs to. The event carries the ID and nothing else.
  subscribe('ticket.changed', ({ ticketId, requesterId }) => {
    sendToStaffAnd(requesterId, 'ticket.changed', { ticketId });
  });
}

// ---------------------------------------------------------------------------
// What the handlers share
// ---------------------------------------------------------------------------

/** What one person is told: the kind of news and the whole sentence. */
type Message = { type: NotificationType; text: string };

/** Who gets which message, by user id. Setting a person twice keeps the later message. */
type Messages = Map<number, Message>;

/**
 * The ticket with everyone on it. `assignedIds` holds the personal assignees and the
 * current members of its groups; `label` is how the sentences name the ticket.
 */
async function loadTicket(ticketId: number) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: {
      id: true,
      title: true,
      status: true,
      requesterId: true,
      assignees: { select: { userId: true } },
      groups: { select: { group: { select: { members: { select: { userId: true } } } } } },
    },
  });
  // Deleted in the meantime: nothing left to tell anyone about.
  if (!ticket) return null;

  const assignedIds = new Set([
    ...ticket.assignees.map((row) => row.userId),
    ...ticket.groups.flatMap((row) => row.group.members.map((member) => member.userId)),
  ]);
  return {
    id: ticket.id,
    status: ticket.status,
    requesterId: ticket.requesterId,
    assignedIds,
    label: `#${ticket.id} ${ticket.title}`,
  };
}

type LoadedTicket = NonNullable<Awaited<ReturnType<typeof loadTicket>>>;

/** The name the sentences use for whoever did it. */
async function actorName(actorId: number): Promise<string> {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: { fullName: true },
  });
  return actor?.fullName ?? 'Someone';
}

/**
 * Writes the notifications and sends the emails. The person who did it is taken out, and
 * so is every account that is not active or may not see the ticket (`canView` in
 * tickets.policy.ts, the rule the ticket page itself uses).
 */
async function deliver(
  ticket: LoadedTicket,
  actorId: number | null,
  messages: Messages,
  options: { email: boolean } = { email: true },
): Promise<void> {
  if (actorId !== null) messages.delete(actorId);
  if (messages.size === 0) return;

  const candidates = await prisma.user.findMany({
    where: { id: { in: [...messages.keys()] }, isActive: true },
    select: { id: true, email: true, emailNotifications: true, role: true },
  });
  const users = candidates.filter((user) => canView(ticket, { userId: user.id, role: user.role }));
  if (users.length === 0) return;

  await prisma.notification.createMany({
    data: users.map((user) => {
      const message = messages.get(user.id)!;
      return {
        userId: user.id,
        ticketId: ticket.id,
        actorId,
        type: message.type,
        message: message.text,
      };
    }),
  });
  // Their open pages are told at once, so the bell's number goes up without a reload.
  sendToUsers(
    users.map((user) => user.id),
    'notification',
    { ticketId: ticket.id },
  );

  if (!options.email) return;
  await Promise.all(
    users
      .filter((user) => user.emailNotifications)
      .map((user) => sendTicketEmail(user.email, ticket.id, messages.get(user.id)!.text)),
  );
}

/**
 * One plain-text email about a ticket: the sentence, and a link to the ticket. It doesn't
 * contain what was written, so nothing confidential travels by email; people read it in
 * Stubbi, where the permission checks are. A failed email is logged and nothing more.
 */
async function sendTicketEmail(to: string, ticketId: number, sentence: string): Promise<void> {
  const text = [
    `${sentence}.`,
    '',
    `Open the ticket: ${config.appOrigin}/tickets/${ticketId}`,
    '',
    'You get this email because email notifications are switched on in your Stubbi profile:',
    `${config.appOrigin}/profile`,
  ].join('\n');

  try {
    await sendEmail({ to, subject: sentence, text });
  } catch (err) {
    logger.error('failed to send a notification email', {
      ticketId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

// ---------------------------------------------------------------------------
// A new ticket
// ---------------------------------------------------------------------------

async function onTicketCreated({ ticketId, actorId }: AppEvents['ticket.created']): Promise<void> {
  // Two look-ups that don't depend on each other, so they run at the same time.
  const [ticket, actor] = await Promise.all([loadTicket(ticketId), actorName(actorId)]);
  if (!ticket) return;

  // Nobody is assigned yet, so every Support user hears about it: in the app only, as an
  // email to the whole team for every ticket would be too much.
  const support = await prisma.user.findMany({
    where: { role: 'SUPPORT', isActive: true },
    select: { id: true },
  });
  const forSupport: Messages = new Map();
  for (const user of support) {
    forSupport.set(user.id, { type: 'TICKET_CREATED', text: `${actor} created ${ticket.label}` });
  }
  // Support created it for the requester: the requester is told separately, below.
  forSupport.delete(ticket.requesterId);
  await deliver(ticket, actorId, forSupport, { email: false });

  if (actorId !== ticket.requesterId) {
    // Created for someone else: that person hears about it like any other news.
    const forRequester: Messages = new Map([
      [
        ticket.requesterId,
        { type: 'TICKET_CREATED', text: `${actor} created ${ticket.label} for you` },
      ],
    ]);
    await deliver(ticket, actorId, forRequester);
    return;
  }

  // Created by the requester themself: no notification about their own action, but an
  // email that confirms the ticket arrived.
  const requester = await prisma.user.findUnique({
    where: { id: ticket.requesterId },
    select: { email: true, isActive: true, emailNotifications: true },
  });
  if (requester?.isActive && requester.emailNotifications) {
    await sendTicketEmail(requester.email, ticket.id, `We received your ticket ${ticket.label}`);
  }
}

// ---------------------------------------------------------------------------
// Assigned
// ---------------------------------------------------------------------------

async function onTicketAssigned(event: AppEvents['ticket.assigned']): Promise<void> {
  const [ticket, actor] = await Promise.all([loadTicket(event.ticketId), actorName(event.actorId)]);
  if (!ticket) return;
  const messages: Messages = new Map();

  // The members of the newly assigned groups, as they are right now...
  const groups = await prisma.group.findMany({
    where: { id: { in: event.groupIds } },
    select: { name: true, members: { select: { userId: true } } },
  });
  for (const group of groups) {
    for (const member of group.members) {
      messages.set(member.userId, {
        type: 'ASSIGNED',
        text: `${actor} assigned ${ticket.label} to your group ${group.name}`,
      });
    }
  }
  // ...then the people assigned by name, which replaces the group message for someone
  // who is both.
  for (const userId of event.userIds) {
    messages.set(userId, { type: 'ASSIGNED', text: `${actor} assigned you to ${ticket.label}` });
  }

  await deliver(ticket, event.actorId, messages);
}

// ---------------------------------------------------------------------------
// Comments and mentions
// ---------------------------------------------------------------------------

async function onTicketCommented(event: AppEvents['ticket.commented']): Promise<void> {
  const [ticket, comment, actor] = await Promise.all([
    loadTicket(event.ticketId),
    prisma.comment.findUnique({
      where: { id: event.commentId },
      select: { body: true, isInternal: true },
    }),
    actorName(event.actorId),
  ]);
  if (!ticket || !comment) return;

  const messages: Messages = new Map();
  const text = comment.isInternal
    ? `${actor} wrote an internal note on ${ticket.label}`
    : `${actor} replied on ${ticket.label}`;
  for (const userId of ticket.assignedIds) messages.set(userId, { type: 'COMMENT', text });
  // The requester never hears about an internal note.
  if (!comment.isInternal) messages.set(ticket.requesterId, { type: 'COMMENT', text });

  await addMentions(messages, ticket, actor, comment);
  await deliver(ticket, event.actorId, messages);
}

/**
 * Adds a "mentioned you" message for everyone the comment mentions who may read it. It
 * replaces a plain "replied" message for the same person: being mentioned says more.
 */
async function addMentions(
  messages: Messages,
  ticket: LoadedTicket,
  actor: string,
  comment: { body: string; isInternal: boolean },
): Promise<void> {
  const text = comment.isInternal
    ? `${actor} mentioned you in an internal note on ${ticket.label}`
    : `${actor} mentioned you on ${ticket.label}`;
  for (const userId of await mentionedUserIds(ticket, comment.body, comment.isInternal)) {
    messages.set(userId, { type: 'MENTION', text });
  }
}

/**
 * The people a text's mentions stand for (shared/src/mentions.ts). Who is meant is read
 * from the mention's address, never from the name in the text, which anyone can type:
 *   - a person: only if they take part in the ticket,
 *   - a group: its current members, if the group is active,
 *   - @all: everyone taking part; @Support / @Admin: those of them with that role.
 * "Taking part" is the requester, everyone assigned and everyone who has written on the
 * ticket (the same people the editor suggests). Whoever may not read the text is left
 * out: for an internal note that is everyone who is not Support or Admin.
 */
async function mentionedUserIds(
  ticket: LoadedTicket,
  text: string,
  isInternal: boolean,
): Promise<number[]> {
  const targets = mentionTargets(text);
  if (targets.length === 0) return [];

  const authors = await prisma.comment.findMany({
    where: { ticketId: ticket.id },
    select: { authorId: true },
    distinct: ['authorId'],
  });
  const participantIds = new Set([
    ticket.requesterId,
    ...ticket.assignedIds,
    ...authors.map((row) => row.authorId),
  ]);
  const participants = await prisma.user.findMany({
    where: { id: { in: [...participantIds] } },
    select: { id: true, role: true },
  });

  // Each person once, with their role, to check below who may read the text.
  const mentioned = new Map<number, Role>();

  // The members of every mentioned group that is active, in one query.
  const groupIds = targets.flatMap((target) => (target.kind === 'group' ? [target.groupId] : []));
  if (groupIds.length > 0) {
    const groups = await prisma.group.findMany({
      where: { id: { in: groupIds }, isActive: true },
      select: { members: { select: { user: { select: { id: true, role: true } } } } },
    });
    for (const group of groups) {
      for (const { user } of group.members) mentioned.set(user.id, user.role);
    }
  }

  for (const target of targets) {
    if (target.kind === 'group') continue;
    for (const person of participants) {
      const meant =
        target.kind === 'all' ||
        (target.kind === 'person' && target.userId === person.id) ||
        (target.kind === 'role' && target.role === person.role);
      if (meant) mentioned.set(person.id, person.role);
    }
  }

  return [...mentioned]
    .filter(([userId, role]) => !isInternal || canSeeInternal({ userId, role }))
    .map(([userId]) => userId);
}

// ---------------------------------------------------------------------------
// Status changes
// ---------------------------------------------------------------------------

async function onStatusChanged(event: AppEvents['ticket.statusChanged']): Promise<void> {
  // No actor: the system closed a ticket that stayed resolved.
  const [ticket, actor] = await Promise.all([
    loadTicket(event.ticketId),
    event.actorId === null ? null : actorName(event.actorId),
  ]);
  if (!ticket) return;

  const messages: Messages = new Map();
  for (const userId of [...ticket.assignedIds, ticket.requesterId]) {
    const forRequester = userId === ticket.requesterId;
    messages.set(userId, {
      type: 'STATUS_CHANGED',
      text: statusSentence(actor, ticket.label, event.from, event.to, forRequester),
    });
  }

  // The note written with the change is a public comment and can mention people too.
  if (event.commentId !== null && actor !== null) {
    const note = await prisma.comment.findUnique({
      where: { id: event.commentId },
      select: { body: true, isInternal: true },
    });
    if (note) await addMentions(messages, ticket, actor, note);
  }

  await deliver(ticket, event.actorId, messages);
}

/** The sentence for a status change, e.g. "Sam Support resolved #42 Printer broken". */
function statusSentence(
  actor: string | null,
  label: string,
  from: TicketStatus,
  to: TicketStatus,
  forRequester: boolean,
): string {
  if (actor === null) {
    return `${label} was closed automatically, ${AUTO_CLOSE_AFTER_DAYS} days after it was resolved`;
  }
  switch (to) {
    case 'RESOLVED':
      return forRequester
        ? `${actor} resolved ${label}. Please confirm the solution or reopen the ticket`
        : `${actor} resolved ${label}`;
    case 'CLOSED':
      return `${actor} closed ${label}`;
    case 'WAITING_ON_REQUESTER':
      return forRequester
        ? `${actor} needs your answer on ${label}`
        : `${actor} is waiting for the requester on ${label}`;
    case 'IN_PROGRESS':
      if (from === 'RESOLVED') return `${actor} reopened ${label}`;
      if (from === 'NEW') return `${actor} started working on ${label}`;
      return `${actor} continued working on ${label}`;
    default:
      // No rule leads back to NEW; kept so the function always returns a sentence.
      return `${actor} changed the status of ${label}`;
  }
}
