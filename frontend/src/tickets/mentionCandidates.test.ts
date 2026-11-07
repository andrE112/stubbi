import { describe, expect, it } from 'vitest';
import { makeComment, makeDetail } from '../test/ticketFixtures.ts';
import { mentionCandidates } from './mentionCandidates.ts';

describe('mentionCandidates', () => {
  const sam = { id: 3, fullName: 'Sam Support' };
  const ada = { id: 1, fullName: 'Ada Admin' };
  const bo = { id: 4, fullName: 'Bo Builder' };
  const groups = [
    { id: 7, name: 'Network team' },
    { id: 8, name: 'Printers' },
  ];

  // Rita asked, Sam is assigned, the network team (Ada, Bo) too, and Bo commented.
  const ticket = makeDetail({
    assignees: [sam],
    groups: [{ id: 7, name: 'Network team', isActive: true, members: [ada, bo] }],
    comments: [makeComment({ author: bo })],
  });

  it('offers the people, then @all and the roles, then every group, in that order', () => {
    expect(mentionCandidates(ticket, 99, groups, false)).toEqual([
      { key: 'person-2', name: 'Rita Requester', address: 'mention:2' },
      { key: 'person-3', name: 'Sam Support', address: 'mention:3' },
      { key: 'person-1', name: 'Ada Admin', address: 'mention:1' },
      { key: 'person-4', name: 'Bo Builder', address: 'mention:4' },
      { key: 'all', name: 'all', address: 'mention:all', detail: 'Everyone on this ticket' },
      {
        key: 'role-SUPPORT',
        name: 'Support',
        address: 'mention:role:SUPPORT',
        detail: 'Support on this ticket',
      },
      {
        key: 'role-ADMIN',
        name: 'Admin',
        address: 'mention:role:ADMIN',
        detail: 'Admins on this ticket',
      },
      { key: 'group-7', name: 'Network team', address: 'mention:group:7', detail: 'Group' },
      { key: 'group-8', name: 'Printers', address: 'mention:group:8', detail: 'Group' },
    ]);
  });

  it('leaves out the viewer, and in an internal note the requester', () => {
    const names = (internal: boolean) =>
      mentionCandidates(ticket, ada.id, groups, internal).map((candidate) => candidate.name);

    expect(names(false)).toEqual([
      'Rita Requester',
      'Sam Support',
      'Bo Builder',
      'all',
      'Support',
      'Admin',
      'Network team',
      'Printers',
    ]);
    expect(names(true)).toEqual([
      'Sam Support',
      'Bo Builder',
      'all',
      'Support',
      'Admin',
      'Network team',
      'Printers',
    ]);
  });

  it('gives a requester the same kinds: @all, the roles and the groups', () => {
    const forRita = mentionCandidates(ticket, 2, groups, false).map((candidate) => candidate.key);
    expect(forRita).toEqual([
      'person-3',
      'person-1',
      'person-4',
      'all',
      'role-SUPPORT',
      'role-ADMIN',
      'group-7',
      'group-8',
    ]);
  });
});
