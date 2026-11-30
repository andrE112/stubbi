import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    // The focus moves to the field with the error, in an effect that can run just after the
    // error text appears, so wait for it.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Email')));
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
          twoFactorEnabled: false,
          mustSetUpTwoFactor: false,
        },
      }),
    );
    renderLoginPage();

    await fillAndSubmit('user@example.com', 'correct-password');

    expect(await screen.findByText('Home page')).toBeTruthy();
  });

  describe('with two-factor login on (ADR-010)', () => {
    const signedIn = {
      accessToken: 'token-abc',
      user: {
        id: 1,
        email: 'user@example.com',
        fullName: 'A User',
        role: 'REQUESTER',
        mustChangePassword: false,
        twoFactorEnabled: true,
        mustSetUpTwoFactor: false,
      },
    };

    /** The password step asks for a code; the code step answers with `codeResponse`. */
    function stubTwoSteps(codeResponse: () => Response) {
      // Typed with both parameters, so the test can read the body each call sent.
      const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>((url) => {
        if (url.includes('/auth/refresh')) {
          return Promise.resolve(
            Response.json(
              { error: { code: 'UNAUTHENTICATED', message: 'Not logged in.' } },
              { status: 401 },
            ),
          );
        }
        if (url.includes('/auth/login/code')) return Promise.resolve(codeResponse());
        if (url.includes('/auth/login')) {
          return Promise.resolve(Response.json({ twoFactorRequired: true }));
        }
        throw new Error(`Unexpected fetch to ${url}`);
      });
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }

    it('asks for the code after the password, then logs in', async () => {
      const fetchMock = stubTwoSteps(() => Response.json(signedIn));
      renderLoginPage();

      await fillAndSubmit('user@example.com', 'correct-password');
      fireEvent.change(await screen.findByLabelText('Code from your app'), {
        target: { value: '123456' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

      expect(await screen.findByText('Home page')).toBeTruthy();
      const codeCall = fetchMock.mock.calls.find(([url]) => url.includes('/auth/login/code'));
      expect(JSON.parse(String(codeCall![1]!.body))).toEqual({ code: '123456' });
    });

    it('takes a recovery code instead, and says when a code is wrong', async () => {
      const fetchMock = stubTwoSteps(() =>
        Response.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'The request contains invalid fields.',
              details: [{ path: 'code', message: 'That code is not right. 4 tries left.' }],
            },
          },
          { status: 400 },
        ),
      );
      renderLoginPage();

      await fillAndSubmit('user@example.com', 'correct-password');
      fireEvent.click(
        await screen.findByRole('button', { name: "I don't have my phone: use a recovery code" }),
      );
      fireEvent.change(screen.getByLabelText('Recovery code'), {
        target: { value: 'abcde-fghij' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

      expect(await screen.findByText('That code is not right. 4 tries left.')).toBeTruthy();
      const codeCall = fetchMock.mock.calls.find(([url]) => url.includes('/auth/login/code'));
      // Typed as it was printed; sent in the form the API compares.
      expect(JSON.parse(String(codeCall![1]!.body))).toEqual({ code: 'ABCDEFGHIJ' });
    });

    it('goes back to the password when the login ran out or had too many wrong codes', async () => {
      stubTwoSteps(() =>
        Response.json(
          {
            error: {
              code: 'UNAUTHENTICATED',
              message: 'Too many wrong codes. Please enter your email and password again.',
            },
          },
          { status: 401 },
        ),
      );
      renderLoginPage();

      await fillAndSubmit('user@example.com', 'correct-password');
      fireEvent.change(await screen.findByLabelText('Code from your app'), {
        target: { value: '000000' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

      expect(await screen.findByText(/Too many wrong codes/)).toBeTruthy();
      expect(screen.getByLabelText('Email')).toBeTruthy();
    });
  });
});
