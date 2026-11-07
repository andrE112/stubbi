import type { Person, TicketDetail } from '@stubbi/shared';

/**
 * The people taking part in a ticket, who can be @-mentioned in what is written on it:
 * the requester, everyone assigned (one by one, then the members of the assigned groups),
 * and everyone who has written a comment or a note with a status change. Each person
 * appears once, in that order, and the viewer is left out (nobody needs to mention themself).
 *
 * mentionCandidates.ts turns them into the editor's suggestions, without the requester
 * while an internal note is written, since they can't read it.
 */
export function ticketParticipants(ticket: TicketDetail, viewerId: number): Person[] {
  const everyone = [
    ticket.requester,
    ...ticket.assignees,
    // A group's current members count as assignees (F-21).
    ...ticket.groups.flatMap((group) => group.members),
    ...ticket.comments.map((comment) => comment.author),
    // flatMap: one actor for each history entry with a note, none for the others (and
    // none for a change the system made by itself).
    ...ticket.events.flatMap((event) => (event.comment && event.actor ? [event.actor] : [])),
  ];

  const participants: Person[] = [];
  for (const person of everyone) {
    const seen = participants.some((other) => other.id === person.id);
    if (!seen && person.id !== viewerId) participants.push(person);
  }
  return participants;
}
