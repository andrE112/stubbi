import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { PublicUser } from '@stubbi/shared';
import { login, logout } from '../../api/auth.ts';
import { apiError } from '../../test/stubApi.ts';
import {
  ChangePasswordPage,
  changePasswordAction,
  changePasswordLoader,
} from './ChangePasswordPage.tsx';

afterEach(async () => {
  cleanup();
  await logout().catch(() => {});
  vi.unstubAllGlobals();
});

const testUser: PublicUser = {
  id: 1,
  email: 'user@example.com',
  fullName: 'A User',
  role: 'REQUESTER',
  mustChangePassword: true,
  twoFactorEnabled: false,
  mustSetUpTwoFactor: false,
};

// One fetch stub handles every /api/auth/* call this page's tests can make:
// logging the test user in first (so the page's loader sees someone logged in),
// a possible /auth/refresh from the loader's one-time startup check, and the
// change-password submission itself (answered by `passwordAnswer`).
function stubFetch(passwordAnswer?: () => Response) {
  const fetchMock = vi.fn((url: string) => {
    if (url.includes('/auth/login') || url.includes('/auth/refresh')) {
      return Promise.resolve(Response.json({ accessToken: 'token-abc', user: testUser }));
    }
    if (url.includes('/auth/password') && passwordAnswer) {
      return Promise.resolve(passwordAnswer());
    }
    throw new Error(`Unexpected fetch to ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function renderChangePasswordPage(passwordAnswer?: () => Response) {
  stubFetch(passwordAnswer);
  // Logs the test user in first, so changePasswordLoader's requireUser() check
  // (frontend/src/auth/guards.ts) finds someone logged in instead of redirecting to
  // /login.
  await login({ email: testUser.email, password: 'temporary-password' });

  const router = createMemoryRouter(
    [
      {
        path: '/change-password',
        element: <ChangePasswordPage />,
        loader: changePasswordLoader,
        action: changePasswordAction,
      },
      { path: '/', element: <p>Home page</p> },
    ],
    { initialEntries: ['/change-password'] },
  );
  render(<RouterProvider router={router} />);
}

async function fillAndSubmit(current: string, next: string, repeat: string) {
  fireEvent.change(await screen.findByLabelText('Current password'), {
    target: { value: current },
  });
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: next } });
  fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: repeat } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
}

describe('ChangePasswordPage', () => {
  it('rejects a new password that breaks the rules', async () => {
    await renderChangePasswordPage();

    // Meets the length/lower-case/digit/special-character rules, but has no
    // upper-case letter.
    await fillAndSubmit('current-password', 'alllowercase1!', 'alllowercase1!');

    expect(await screen.findByText('Password must contain an upper-case letter.')).toBeTruthy();
  });

  it("rejects when the repeated password doesn't match", async () => {
    await renderChangePasswordPage();

    await fillAndSubmit('current-password', 'Valid1234!@', 'Different1234!@');

    expect(await screen.findByText('Passwords do not match.')).toBeTruthy();
  });

  it("shows the server's answer when the current password is wrong", async () => {
    await renderChangePasswordPage(() =>
      apiError(401, 'UNAUTHENTICATED', 'Your current password is incorrect.'),
    );

    await fillAndSubmit('wrong-password', 'Valid1234!@', 'Valid1234!@');

    expect(await screen.findByText('Your current password is incorrect.')).toBeTruthy();
  });

  it('goes on to the app once the new password is saved', async () => {
    await renderChangePasswordPage(() =>
      Response.json({
        accessToken: 'token-new',
        user: { ...testUser, mustChangePassword: false },
      }),
    );

    await fillAndSubmit('temporary-password', 'Valid1234!@', 'Valid1234!@');

    expect(await screen.findByText('Home page')).toBeTruthy();
  });
});
