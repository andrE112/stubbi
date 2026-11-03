import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { logout } from '../../api/auth.ts';
import { LoginPage, loginAction, loginLoader } from './LoginPage.tsx';

afterEach(async () => {
  cleanup();
  // api/auth.ts and api/client.ts keep the access token and the current user in
  // module variables. logout() clears both (ignoring any fetch failure, since the
  // point here is just resetting local state), so the next test starts logged out.
  await logout().catch(() => {});
  vi.unstubAllGlobals();
});

// Routes the stubbed fetch by which /api/auth/* endpoint it's for. /auth/refresh is
// always made to "fail" (as if there's no refresh cookie), which is what lets
// loginLoader render the form instead of redirecting straight to "/".
function stubFetch(loginResponse: () => Response) {
  const fetchMock = vi.fn((url: string) => {
    if (url.includes('/auth/refresh')) {
      return Promise.resolve(
        Response.json(
          { error: { code: 'UNAUTHENTICATED', message: 'Not logged in.' } },
          { status: 401 },
        ),
      );
    }
    if (url.includes('/auth/login')) {
      return Promise.resolve(loginResponse());
    }
    throw new Error(`Unexpected fetch to ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderLoginPage() {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage />, loader: loginLoader, action: loginAction },
      { path: '/', element: <p>Home page</p> },
    ],
    { initialEntries: ['/login'] },
  );
  render(<RouterProvider router={router} />);
}

async function fillAndSubmit(email: string, password: string) {
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
}

describe('LoginPage', () => {
  it('shows a validation error for an invalid email, without calling the API', async () => {
    const fetchMock = stubFetch(() => Response.json({}));
    renderLoginPage();

    await fillAndSubmit('not-an-email', 'whatever-password');

    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/auth/login'))).toBe(false);
  });

  it("shows the API's message when login fails", async () => {
    stubFetch(() =>
      Response.json(
        { error: { code: 'UNAUTHENTICATED', message: 'Email or password is incorrect.' } },
        { status: 401 },
      ),
    );
    renderLoginPage();

    await fillAndSubmit('user@example.com', 'wrong-password');

    expect(await screen.findByText('Email or password is incorrect.')).toBeTruthy();
  });

  it('redirects to / after a successful login', async () => {
    stubFetch(() =>
      Response.json({
        accessToken: 'token-abc',
        user: {
          id: 1,
          email: 'user@example.com',
          fullName: 'A User',
          role: 'REQUESTER',
          mustChangePassword: false,
        },
      }),
    );
    renderLoginPage();

    await fillAndSubmit('user@example.com', 'correct-password');

    expect(await screen.findByText('Home page')).toBeTruthy();
  });
});
