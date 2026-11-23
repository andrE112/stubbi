import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PasswordField } from './PasswordField.tsx';

afterEach(() => {
  cleanup();
});

describe('PasswordField', () => {
  it('hides the password until the Show button is pressed, and hides it again', () => {
    render(<PasswordField id="pw" label="New password" />);
    const input = screen.getByLabelText('New password');
    expect(input.getAttribute('type')).toBe('password');

    fireEvent.click(screen.getByRole('button', { name: 'Show new password' }));
    expect(input.getAttribute('type')).toBe('text');

    fireEvent.click(screen.getByRole('button', { name: 'Hide new password' }));
    expect(input.getAttribute('type')).toBe('password');
  });

  it('ties its error to the field', () => {
    render(<PasswordField id="pw" label="Password" error="Too short." />);
    const input = screen.getByLabelText('Password');

    expect(input.getAttribute('aria-invalid')).toBe('true');
    const errorId = input.getAttribute('aria-describedby');
    expect(errorId && document.getElementById(errorId)?.textContent).toBe('Too short.');
  });
});
