import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { PublicUser, Role } from '@stubbi/shared';
import { AuthProvider } from '../../auth/AuthContext.tsx';
import { AssigneeNames } from './AssigneeNames.tsx';
import { UserName } from './UserName.tsx';

afterEach(cleanup);

const sam = { id: 3, fullName: 'Sam Support' };
const ada = { id: 1, fullName: 'Ada Admin' };
const bo = { id: 4, fullName: 'Bo Builder' };
const network = { id: 7, name: 'Network team', isActive: true, members: [ada, bo] };

function viewer(role: Role): PublicUser {
  return {
    id: 99,
    email: 'me@example.com',
    fullName: 'Me',
    role,
    mustChangePassword: false,
    twoFactorEnabled: false,
    mustSetUpTwoFactor: false,
  };
}

/** Renders inside a router (for the links) as the given viewer. */
function renderAs(role: Role | null, ui: React.ReactNode) {
  return render(
    <MemoryRouter>
      <AuthProvider initialUser={role ? viewer(role) : null}>{ui}</AuthProvider>
    </MemoryRouter>,
  );
}

describe('UserName', () => {
  it("links to the person's profile for an admin", () => {
    renderAs('ADMIN', <UserName user={sam} />);
    expect(screen.getByRole('link', { name: 'Sam Support' }).getAttribute('href')).toBe('/users/3');
  });

  it('is plain text for everybody else, and outside a login', () => {
    for (const role of ['SUPPORT', 'REQUESTER', null] as const) {
      renderAs(role, <UserName user={sam} />);
      expect(screen.getByText('Sam Support')).toBeTruthy();
      expect(screen.queryByRole('link')).toBeNull();
      cleanup();
    }
  });
});

describe('AssigneeNames', () => {
  const text = (assignees = [sam], groups = [network]) => {
    const { container } = renderAs(
      'SUPPORT',
      <AssigneeNames assignees={assignees} groups={groups} />,
    );
    return container.textContent;
  };

  it('says "Unassigned" when there is nobody and no group', () => {
    expect(text([], [])).toBe('Unassigned');
  });

  it('lists the people in their order, then each group with its members in brackets', () => {
    expect(text([sam, ada], [])).toBe('Sam Support, Ada Admin');
    cleanup();
    expect(text([sam], [network])).toBe('Sam Support, Network team (Ada Admin, Bo Builder)');
  });

  it('shows a group without members by its name alone', () => {
    expect(text([], [{ id: 8, name: 'Printers', isActive: true, members: [] }, network])).toBe(
      'Printers, Network team (Ada Admin, Bo Builder)',
    );
  });

  it('makes every person a link for an admin, the group names not', () => {
    renderAs('ADMIN', <AssigneeNames assignees={[sam]} groups={[network]} />);
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Sam Support',
      'Ada Admin',
      'Bo Builder',
    ]);
  });
});
