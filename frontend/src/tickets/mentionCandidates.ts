import { mentionAddress } from '@stubbi/shared';
import type { GroupOption, TicketDetail } from '@stubbi/shared';
import type { MentionCandidate } from '../components/MarkdownEditor/mentions.ts';
import { ticketParticipants } from './participants.ts';

/**
 * Everyone and everything that can be @-mentioned on a ticket, in the order the editor
 * suggests them (F-12, F-20):
 * 1. the ticket's participants (participants.ts), without the viewer,
 * 2. @all, @Support and @Admin: everyone taking part, or everyone with that role,
 * 3. every active group.
 * Requesters get all of them too. In an internal note (`internal`) the requester is left
 * out, since they can't read it.
 *
 * The addresses come from shared/src/mentions.ts, so the frontend and the API read them the
 * same way.
 */
export function mentionCandidates(
  ticket: TicketDetail,
  viewerId: number,
  groups: GroupOption[],
  internal: boolean,
): MentionCandidate[] {
  const people = ticketParticipants(ticket, viewerId).filter(
    (person) => !(internal && person.id === ticket.requester.id),
  );

  return [
    ...people.map((person) => ({
      key: `person-${person.id}`,
      name: person.fullName,
      address: mentionAddress({ kind: 'person', userId: person.id }),
    })),
    {
      key: 'all',
      name: 'all',
      address: mentionAddress({ kind: 'all' }),
      detail: 'Everyone on this ticket',
    },
    {
      key: 'role-SUPPORT',
      name: 'Support',
      address: mentionAddress({ kind: 'role', role: 'SUPPORT' }),
      detail: 'Support on this ticket',
    },
    {
      key: 'role-ADMIN',
      name: 'Admin',
      address: mentionAddress({ kind: 'role', role: 'ADMIN' }),
      detail: 'Admins on this ticket',
    },
    ...groups.map((group) => ({
      key: `group-${group.id}`,
      name: group.name,
      address: mentionAddress({ kind: 'group', groupId: group.id }),
      detail: 'Group',
    })),
  ];
}
