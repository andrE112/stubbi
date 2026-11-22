import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Group, GroupActions, PublicUser } from '@stubbi/shared';
import {
  adminUser,
  apiError,
  bodyOf,
  callsTo,
  requesterUser,
  resetApiStub,
  stubApiAs,
} from '../../test/stubApi.ts';
import type { StubbedEndpoints } from '../../test/stubApi.ts';
import { GroupsPage, groupsLoader } from './GroupsPage.tsx';
import { groupsAction } from './groupsAction.ts';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const supportUser: PublicUser = {
  id: 3,
  email: 'sam@example.com',
  fullName: 'Sam Support',
  role: 'SUPPORT',
  mustChangePassword: false,
  twoFactorEnabled: true,
  mustSetUpTwoFactor: false,
};

const sam = { id: 3, fullName: 'Sam Support' };
const bo = { id: 4, fullName: 'Bo Builder' };
const cy = { id: 5, fullName: 'Cy Colleague' };

/** What nobody may do with a group. */
const noGroupActions: GroupActions = {
  canEdit: false,
  canAddMembers: false,
  canRemoveMembers: false,
  canLeave: false,
  canRequestToJoin: false,
  canWithdrawRequest: false,
  canAnswerRequests: false,
};

/** The "Network team" with Bo and Sam in it and Cy's open request, allowing nothing. */
function makeGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: 7,
    name: 'Network team',
    isActive: true,
    members: [bo, sam],
    joinRequests: [{ id: 50, user: cy, createdAt: '2026-11-05T09:00:00.000Z' }],
    myJoinRequestId: null,
    queueSize: 0,
    actions: noGroupActions,
    ...overrides,
  };
}

// The people for the "Add a member" dropdown.
const staffOptions = () =>
  Response.json([
    { id: 1, fullName: 'Ada Admin', role: 'ADMIN' },
    { id: 3, fullName: 'Sam Support', role: 'SUPPORT' },
    { id: 4, fullName: 'Bo Builder', role: 'SUPPORT' },
    { id: 5, fullName: 'Cy Colleague', role: 'SUPPORT' },
  ]);

function stubGroupsApi(user: PublicUser, groups: Group[], endpoints: StubbedEndpoints = {}) {
  return stubApiAs(user, {
    'GET /api/groups': () => Response.json(groups),
    'GET /api/users/options': staffOptions,
    ...endpoints,
  });
}

function renderGroupsPage() {
  const router = createMemoryRouter(
    [
      { path: '/groups', element: <GroupsPage />, loader: groupsLoader, action: groupsAction },
      { path: '/forbidden', element: <p>Forbidden page</p> },
    ],
    { initialEntries: ['/groups'] },
  );
  render(<RouterProvider router={router} />);
}

/** A group's part of the page: a <section> named by the group's heading. */
async function groupRegion(name: string) {
  return within(await screen.findByRole('region', { name }));
}

/** The buttons in a group's part of the page, by the name a screen reader reads out. */
function buttonNames(region: ReturnType<typeof within>) {
  return region
    .queryAllByRole('button')
    .map((button: HTMLElement) => button.getAttribute('aria-label') ?? button.textContent);
}

describe('GroupsPage', () => {
  it('sends requesters to the forbidden page', async () => {
    const fetchStub = await stubGroupsApi(requesterUser, []);
    renderGroupsPage();

    expect(await screen.findByText('Forbidden page')).toBeTruthy();
    expect(callsTo(fetchStub, 'GET', '/api/groups')).toHaveLength(0);
  });

  it('shows an empty state, and the "New group" form only to admins', async () => {
    await stubGroupsApi(supportUser, []);
    renderGroupsPage();

    expect(await screen.findByText('There are no groups yet.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'New group' })).toBeNull();
    cleanup();
    await resetApiStub();

    await stubGroupsApi(adminUser, []);
    renderGroupsPage();
    expect(await screen.findByRole('region', { name: 'New group' })).toBeTruthy();
  });

  it('shows each group with its members, and marks an inactive one', async () => {
    const fetchStub = await stubGroupsApi(supportUser, [
      makeGroup({ queueSize: 3 }),
      makeGroup({ id: 8, name: 'Old team', isActive: false, members: [] }),
    ]);
    renderGroupsPage();

    const network = await groupRegion('Network team');
    const members = within(network.getByRole('list', { name: 'Members' }));
    expect(members.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Bo Builder',
      'Sam Support (you)',
    ]);
    expect(network.queryByText('Inactive')).toBeNull();
    // Its queue (F-24): the tickets nobody has taken yet.
    expect(network.getByText('Queue: 3 tickets waiting to be taken')).toBeTruthy();

    const old = await groupRegion('Old team');
    expect(old.getByText('Inactive')).toBeTruthy();
    expect(old.getByText('No members yet.')).toBeTruthy();
    expect(old.getByText('Queue: nothing waiting')).toBeTruthy();
    expect(callsTo(fetchStub, 'GET', '/api/users/options')[0][0]).toBe(
      '/api/users/options?role=SUPPORT&role=ADMIN',
    );
  });

  it('shows each button only when its action allows it', async () => {
    // One group per action, each allowing only that one.
    const only = (action: keyof GroupActions) => ({ ...noGroupActions, [action]: true });
    await stubGroupsApi(supportUser, [
      makeGroup({ id: 1, name: 'Nothing' }),
      makeGroup({ id: 2, name: 'Edit', actions: only('canEdit') }),
      makeGroup({ id: 3, name: 'Add', actions: only('canAddMembers') }),
      makeGroup({ id: 4, name: 'Remove', actions: only('canRemoveMembers') }),
      makeGroup({ id: 5, name: 'Leave', actions: only('canLeave') }),
      makeGroup({ id: 6, name: 'Join', members: [bo], actions: only('canRequestToJoin') }),
      makeGroup({
        id: 7,
        name: 'Withdraw',
        members: [bo],
        myJoinRequestId: 60,
        actions: only('canWithdrawRequest'),
      }),
      makeGroup({ id: 8, name: 'Answer', actions: only('canAnswerRequests') }),
    ]);
    renderGroupsPage();

    const nothing = await groupRegion('Nothing');
    expect(buttonNames(nothing)).toEqual([]);
    // Nor the open requests, nor the dropdown, without the matching action.
    expect(nothing.queryByText('Requests to join')).toBeNull();
    expect(nothing.queryByLabelText('Add a member')).toBeNull();

    expect(buttonNames(await groupRegion('Edit'))).toEqual(['Rename Edit', 'Deactivate Edit']);

    const add = await groupRegion('Add');
    expect(buttonNames(add)).toEqual(['Add']);
    // Only people who aren't members yet.
    const select = add.getByLabelText('Add a member') as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.text)).toEqual([
      'Choose a person…',
      'Ada Admin',
      'Cy Colleague',
    ]);

    // Anyone but the current user (who leaves instead).
    expect(buttonNames(await groupRegion('Remove'))).toEqual(['Remove Bo Builder']);
    expect(buttonNames(await groupRegion('Leave'))).toEqual(['Leave Leave']);
    expect(buttonNames(await groupRegion('Join'))).toEqual(['Ask to join']);

    const withdraw = await groupRegion('Withdraw');
    expect(buttonNames(withdraw)).toEqual(['Withdraw']);
    expect(withdraw.getByText('Request sent')).toBeTruthy();

    const answer = await groupRegion('Answer');
    expect(buttonNames(answer)).toEqual(['Accept Cy Colleague', 'Decline Cy Colleague']);
    expect(answer.getByText('Requests to join')).toBeTruthy();
  });

  describe('sends the right request for each button', () => {
    const allActions: GroupActions = {
      canEdit: true,
      canAddMembers: true,
      canRemoveMembers: true,
      canLeave: true,
      canRequestToJoin: false,
      canWithdrawRequest: false,
      canAnswerRequests: true,
    };
    const groups = [
      makeGroup({ actions: allActions }),
      makeGroup({ id: 8, name: 'Old team', isActive: false, actions: allActions }),
      makeGroup({
        id: 9,
        name: 'Printers',
        members: [bo],
        joinRequests: [],
        actions: { ...noGroupActions, canRequestToJoin: true },
      }),
      makeGroup({
        id: 10,
        name: 'Servers',
        members: [bo],
        joinRequests: [],
        myJoinRequestId: 61,
        actions: { ...noGroupActions, canWithdrawRequest: true },
      }),
    ];
    // Every change answers with the group (the stub doesn't change it; it only counts).
    const answer = () => Response.json(groups[0]);

    it.each([
      ['Network team', 'Deactivate Network team', 'PATCH', '/api/groups/7', { isActive: false }],
      ['Old team', 'Activate Old team', 'PATCH', '/api/groups/8', { isActive: true }],
      ['Network team', 'Remove Bo Builder', 'DELETE', '/api/groups/7/members/4', null],
      ['Network team', 'Leave Network team', 'DELETE', '/api/groups/7/members/3', null],
      [
        'Network team',
        'Accept Cy Colleague',
        'POST',
        '/api/groups/7/join-requests/50/accept',
        null,
      ],
      ['Network team', 'Decline Cy Colleague', 'DELETE', '/api/groups/7/join-requests/50', null],
      ['Printers', 'Ask to join', 'POST', '/api/groups/9/join-requests', null],
      ['Servers', 'Withdraw', 'DELETE', '/api/groups/10/join-requests/61', null],
    ])('%s: "%s" sends %s %s', async (group, button, method, path, body) => {
      const fetchStub = await stubGroupsApi(supportUser, groups, {
        [`${method} ${path}`]: answer,
      });
      renderGroupsPage();

      fireEvent.click((await groupRegion(group)).getByRole('button', { name: button }));

      await waitFor(() => expect(callsTo(fetchStub, method, path)).toHaveLength(1));
      if (body) expect(bodyOf(callsTo(fetchStub, method, path)[0][1])).toEqual(body);
      // The page loads the groups again, to show the change.
      await waitFor(() => expect(callsTo(fetchStub, 'GET', '/api/groups')).toHaveLength(2));
    });

    it('adds the chosen person', async () => {
      const fetchStub = await stubGroupsApi(supportUser, groups, {
        'POST /api/groups/7/members': answer,
      });
      renderGroupsPage();

      const network = await groupRegion('Network team');
      const add = network.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
      expect(add.disabled).toBe(true);
      fireEvent.change(network.getByLabelText('Add a member'), { target: { value: '1' } });
      fireEvent.click(add);

      await waitFor(() =>
        expect(callsTo(fetchStub, 'POST', '/api/groups/7/members')).toHaveLength(1),
      );
      expect(bodyOf(callsTo(fetchStub, 'POST', '/api/groups/7/members')[0][1])).toEqual({
        userId: 1,
      });
    });

    it('renames a group in a dialog', async () => {
      const fetchStub = await stubGroupsApi(adminUser, groups, {
        'PATCH /api/groups/7': answer,
      });
      renderGroupsPage();

      fireEvent.click(
        (await groupRegion('Network team')).getByRole('button', { name: 'Rename Network team' }),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Rename group' });
      const input = within(dialog).getByLabelText('Name') as HTMLInputElement;
      expect(input.value).toBe('Network team');
      fireEvent.change(input, { target: { value: 'Networking' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(dialog.hasAttribute('open')).toBe(false));
      expect(bodyOf(callsTo(fetchStub, 'PATCH', '/api/groups/7')[0][1])).toEqual({
        name: 'Networking',
      });
    });
  });

  describe('a new group', () => {
    it('is created with the name typed, and the box is emptied', async () => {
      const fetchStub = await stubGroupsApi(adminUser, [], {
        'POST /api/groups': () => Response.json(makeGroup(), { status: 201 }),
      });
      renderGroupsPage();

      const input = (await screen.findByLabelText('Name')) as HTMLInputElement;
      fireEvent.change(input, { target: { value: 'Network team' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create group' }));

      await waitFor(() => expect(callsTo(fetchStub, 'POST', '/api/groups')).toHaveLength(1));
      expect(bodyOf(callsTo(fetchStub, 'POST', '/api/groups')[0][1])).toEqual({
        name: 'Network team',
      });
      await waitFor(() => expect(input.value).toBe(''));
    });

    it('checks the name before calling the API', async () => {
      const fetchStub = await stubGroupsApi(adminUser, []);
      renderGroupsPage();

      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'x' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create group' }));

      expect(await screen.findByText('Enter a group name.')).toBeTruthy();
      expect(callsTo(fetchStub, 'POST', '/api/groups')).toHaveLength(0);
    });

    it('shows the API error when the name is already used', async () => {
      await stubGroupsApi(adminUser, [], {
        'POST /api/groups': () =>
          apiError(409, 'CONFLICT', 'A group with this name already exists.'),
      });
      renderGroupsPage();

      fireEvent.change(await screen.findByLabelText('Name'), {
        target: { value: 'Network team' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Create group' }));

      expect((await screen.findByRole('alert')).textContent).toBe(
        'A group with this name already exists.',
      );
    });
  });

  it('shows a refused change inside the group it is about', async () => {
    await stubGroupsApi(
      supportUser,
      [
        makeGroup({ actions: { ...noGroupActions, canAnswerRequests: true } }),
        makeGroup({ id: 8, name: 'Old team' }),
      ],
      {
        'POST /api/groups/7/join-requests/50/accept': () =>
          apiError(409, 'CONFLICT', 'This request has been answered already.'),
      },
    );
    renderGroupsPage();

    const network = await groupRegion('Network team');
    fireEvent.click(network.getByRole('button', { name: 'Accept Cy Colleague' }));

    expect((await network.findByRole('alert')).textContent).toBe(
      'This request has been answered already.',
    );
    expect((await groupRegion('Old team')).queryByRole('alert')).toBeNull();
  });
});
