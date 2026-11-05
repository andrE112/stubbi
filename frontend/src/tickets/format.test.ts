import { describe, expect, it } from 'vitest';
import { formatAssignees } from './format.ts';

describe('formatAssignees', () => {
  const sam = { id: 3, fullName: 'Sam Support' };
  const ada = { id: 1, fullName: 'Ada Admin' };
  const bo = { id: 4, fullName: 'Bo Builder' };
  const network = { id: 7, name: 'Network team', isActive: true, members: [ada, bo] };

  it('says "Unassigned" when there is nobody and no group', () => {
    expect(formatAssignees([], [])).toBe('Unassigned');
  });

  it('lists the people in their order', () => {
    expect(formatAssignees([sam, ada], [])).toBe('Sam Support, Ada Admin');
  });

  it('lists each group after the people, with its members in brackets', () => {
    expect(formatAssignees([sam], [network])).toBe(
      'Sam Support, Network team (Ada Admin, Bo Builder)',
    );
    expect(formatAssignees([], [network])).toBe('Network team (Ada Admin, Bo Builder)');
  });

  it('shows a group without members by its name alone', () => {
    expect(
      formatAssignees([], [{ id: 8, name: 'Printers', isActive: true, members: [] }, network]),
    ).toBe('Printers, Network team (Ada Admin, Bo Builder)');
  });
});
