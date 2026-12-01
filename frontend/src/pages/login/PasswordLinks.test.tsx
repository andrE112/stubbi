import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { logout } from '../../api/auth.ts';
import { ForgotPasswordPage, forgotPasswordAction } from './ForgotPasswordPage.tsx';
import { LoginPage, loginAction, loginLoader } from './LoginPage.tsx';
import { SetPasswordPage, setPasswordAction } from './SetPasswordPage.tsx';

// The two pages of ADR-012: "Forgot your password?" and the page the emailed link opens.

afterEach(async () => {
  cleanup();
  await logout().catch(() => {});
  vi.unstubAllGlobals();
});

type Answer = () => Response;

// A stubbed fetch: /auth/refresh always fails (nobody is logged in); the other /api paths
// answer as given. Returns the mock, to look at what was sent.
function stubFetch(answers: Record<string, Answer>) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url.includes('/auth/refresh') || url.includes('/auth/logout')) {
      return Promise.resolve(
        Response.json({ error: { code: 'UNAUTHENTICATED', message: 'No.' } }, { status: 401 }),
      );
    }
    const path = Object.keys(answers).find((key) => url.endsWith(key));
    if (!path) throw new Error(`Unexpected fetch to ${url} (${init?.method ?? 'GET'})`);
    return Promise.resolve(answers[path]!());
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function bodyOf(fetchMock: ReturnType<typeof stubFetch>, path: string) {
  const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith(path));
  return JSON.parse(String(call?.[1]?.body));
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage />, loader: loginLoader, action: loginAction },
      { path: '/forgot-password', element: <ForgotPasswordPage />, action: forgotPasswordAction },
      { path: '/set-password', element: <SetPasswordPage />, action: setPasswordAction },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const noContent = () => new Response(null, { status: 204 });

describe('Forgot your password?', () => {
  it('is linked from the login page', async () => {
    stubFetch({});
    const router = renderAt('/login');
    fireEvent.click(await screen.findByRole('link', { name: 'Forgot your password?' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/forgot-password'));
  });

  it('sends the email and answers the same whatever it is', async () => {
    const fetchMock = stubFetch({ '/auth/password-forgotten': noContent });
    renderAt('/forgot-password');

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: ' Rita@Example.com ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }));

    expect((await screen.findByRole('status')).textContent).toMatch(
      /If an account exists for this email/,
    );
    // The old password keeps working: the page says so.
    expect(screen.getByRole('status').textContent).toMatch(/current password keeps working/);
    expect(bodyOf(fetchMock, '/auth/password-forgotten')).toEqual({ email: 'rita@example.com' });
  });

  it('checks the email before asking the API', async () => {
    const fetchMock = stubFetch({});
    renderAt('/forgot-password');

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('forgotten'))).toBe(false);
  });
});

describe('Choose your password (the emailed link)', () => {
  const TOKEN = 'abcDEF0123456789abcDEF0123456789abcDEF01234';

  it('sends the token from after "#" with the new password, then asks to log in', async () => {
    const fetchMock = stubFetch({ '/auth/password-token': noContent });
    renderAt(`/set-password#token=${TOKEN}`);

    fireEvent.change(await screen.findByLabelText('New password'), {
      target: { value: 'Brand-New-Pass-42!' },
    });
    fireEvent.change(screen.getByLabelText('Repeat new password'), {
      target: { value: 'Brand-New-Pass-42!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    expect((await screen.findByRole('status')).textContent).toMatch(/new password is set/);
    expect(screen.getByRole('link', { name: 'Log in' })).toBeTruthy();
    expect(bodyOf(fetchMock, '/auth/password-token')).toEqual({
      token: TOKEN,
      newPassword: 'Brand-New-Pass-42!',
    });
  });

  it('keeps the password rules and the repeat check in the browser', async () => {
    const fetchMock = stubFetch({});
    renderAt(`/set-password#token=${TOKEN}`);

    fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: 'other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
    expect(await screen.findByText('Passwords do not match.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
    // One of the password rules' messages (the same rules as everywhere else).
    expect(await screen.findByText(/^Password must/)).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('password-token'))).toBe(
      false,
    );
  });

  it("shows the API's message for a link that no longer works", async () => {
    stubFetch({
      '/auth/password-token': () =>
        Response.json(
          {
            error: {
              code: 'PASSWORD_LINK_INVALID',
              message: 'This link is no longer valid. Ask for a new one.',
            },
          },
          { status: 400 },
        ),
    });
    renderAt(`/set-password#token=${TOKEN}`);

    fireEvent.change(await screen.findByLabelText('New password'), {
      target: { value: 'Brand-New-Pass-42!' },
    });
    fireEvent.change(screen.getByLabelText('Repeat new password'), {
      target: { value: 'Brand-New-Pass-42!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'This link is no longer valid. Ask for a new one.',
    );
  });

  it('says so when the link has no token', async () => {
    stubFetch({});
    renderAt('/set-password');
    expect((await screen.findByRole('alert')).textContent).toMatch(/link is incomplete/);
    expect(screen.queryByLabelText('New password')).toBeNull();
  });
});
