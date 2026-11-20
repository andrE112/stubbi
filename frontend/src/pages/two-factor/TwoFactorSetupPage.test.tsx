import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { PublicUser } from '@stubbi/shared';
import { requireUser } from '../../auth/guards.ts';
import { apiError, bodyOf, callsTo, resetApiStub, stubApiAs } from '../../test/stubApi.ts';
import {
  TwoFactorSetupPage,
  twoFactorSetupAction,
  twoFactorSetupLoader,
  twoFactorSetupShouldRevalidate,
} from './TwoFactorSetupPage.tsx';

// Setting up two-factor login (ADR-010).

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const sam: PublicUser = {
  id: 3,
  email: 'sam@example.com',
  fullName: 'Sam Support',
  role: 'SUPPORT',
  mustChangePassword: false,
  twoFactorEnabled: false,
  mustSetUpTwoFactor: true,
};

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const CODES = ['ABCDE-FGHIJ', 'KLMNO-PQRST'];

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/two-factor/setup',
        element: <TwoFactorSetupPage />,
        loader: twoFactorSetupLoader,
        action: twoFactorSetupAction,
        shouldRevalidate: twoFactorSetupShouldRevalidate,
      },
      {
        path: '/',
        element: <p>Dashboard</p>,
        loader: async ({ request }) => requireUser(request),
      },
      { path: '/profile', element: <p>Profile page</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const setupEndpoints = {
  'POST /api/auth/two-factor/setup': () =>
    Response.json({ secret: SECRET, otpauthUri: `otpauth://totp/Stubbi:sam?secret=${SECRET}` }),
  'POST /api/auth/two-factor/enable': () => Response.json({ recoveryCodes: CODES }),
};

describe('TwoFactorSetupPage', () => {
  it('is where Support and Admin go first, before any other page', async () => {
    await stubApiAs(sam, setupEndpoints);
    const router = renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Set up two-factor login' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/two-factor/setup');
    expect(screen.getByText(/Set it up to continue/)).toBeTruthy();
  });

  it('asks for the password, shows the QR code and key, and then the recovery codes', async () => {
    const fetchStub = await stubApiAs(sam, setupEndpoints);
    renderAt('/two-factor/setup');

    fireEvent.change(await screen.findByLabelText('Your password'), {
      target: { value: 'my-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    expect(
      await screen.findByRole('img', { name: 'QR code for your authenticator app' }),
    ).toBeTruthy();
    // The key in groups of four, to type in by hand.
    expect(screen.getByText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')).toBeTruthy();
    expect(bodyOf(callsTo(fetchStub, 'POST', '/api/auth/two-factor/setup')[0]![1])).toEqual({
      password: 'my-password',
    });

    fireEvent.change(screen.getByLabelText('The 6-digit code your app shows'), {
      target: { value: '123 456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on two-factor login' }));

    const list = await screen.findByRole('list', { name: 'Recovery codes' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(CODES);
    expect(bodyOf(callsTo(fetchStub, 'POST', '/api/auth/two-factor/enable')[0]![1])).toEqual({
      code: '123456',
    });
    expect(
      screen.getByRole('link', { name: 'I have saved the codes. Continue' }).getAttribute('href'),
    ).toBe('/');
  });

  it('continues to the page the person wanted before logging in', async () => {
    await stubApiAs(sam, setupEndpoints);
    renderAt('/two-factor/setup?from=%2Ftickets%2F42');

    fireEvent.change(await screen.findByLabelText('Your password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.change(await screen.findByLabelText('The 6-digit code your app shows'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on two-factor login' }));

    const link = await screen.findByRole('link', { name: 'I have saved the codes. Continue' });
    expect(link.getAttribute('href')).toBe('/tickets/42');
  });

  it('keeps the QR code on screen when the code was wrong', async () => {
    await stubApiAs(sam, {
      ...setupEndpoints,
      'POST /api/auth/two-factor/enable': () =>
        Response.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'The request contains invalid fields.',
              details: [{ path: 'code', message: 'That code is not right.' }],
            },
          },
          { status: 400 },
        ),
    });
    renderAt('/two-factor/setup');

    fireEvent.change(await screen.findByLabelText('Your password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.change(await screen.findByLabelText('The 6-digit code your app shows'), {
      target: { value: '000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on two-factor login' }));

    expect(await screen.findByText('That code is not right.')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'QR code for your authenticator app' })).toBeTruthy();
  });

  it('says so when the password is wrong', async () => {
    await stubApiAs(sam, {
      'POST /api/auth/two-factor/setup': () =>
        Response.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'The request contains invalid fields.',
              details: [{ path: 'password', message: 'Your password is not right.' }],
            },
          },
          { status: 400 },
        ),
    });
    renderAt('/two-factor/setup');
    fireEvent.change(await screen.findByLabelText('Your password'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText('Your password is not right.')).toBeTruthy();
  });

  it('sends someone who has it on already to the profile page', async () => {
    await stubApiAs({ ...sam, twoFactorEnabled: true, mustSetUpTwoFactor: false }, {});
    renderAt('/two-factor/setup');
    expect(await screen.findByText('Profile page')).toBeTruthy();
  });

  it('shows the API message when something else went wrong', async () => {
    await stubApiAs(sam, {
      'POST /api/auth/two-factor/setup': () =>
        apiError(409, 'CONFLICT', 'Two-factor login is already on.'),
    });
    renderAt('/two-factor/setup');
    fireEvent.change(await screen.findByLabelText('Your password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText('Two-factor login is already on.')).toBeTruthy();
  });
});
