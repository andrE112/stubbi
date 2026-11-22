import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { TextField } from '../components/TextField/TextField.tsx';
import { useFocusFirstError } from './useFocusFirstError.ts';

afterEach(cleanup);

// A small form like the app's: the errors come from outside, as from a route's action.
function TestForm({ fieldErrors }: { fieldErrors?: Record<string, string> }) {
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, fieldErrors);
  return (
    <form ref={formRef}>
      <TextField id="name" name="name" label="Name" error={fieldErrors?.name} />
      <TextField id="email" name="email" label="Email" error={fieldErrors?.email} />
      <button type="submit">Save</button>
    </form>
  );
}

describe('useFocusFirstError', () => {
  it('focuses the first field with an error once the errors arrive', () => {
    const { rerender } = render(<TestForm />);
    screen.getByRole('button', { name: 'Save' }).focus();

    rerender(<TestForm fieldErrors={{ email: 'Enter an email.' }} />);
    expect(document.activeElement).toBe(screen.getByLabelText('Email'));

    // Errors in both fields: the first one in the form wins.
    rerender(<TestForm fieldErrors={{ email: 'Enter an email.', name: 'Enter a name.' }} />);
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
  });

  it('leaves the focus alone without errors, and while the same errors stay', () => {
    const errors = { name: 'Enter a name.' };
    const { rerender } = render(<TestForm fieldErrors={{}} />);
    const save = screen.getByRole('button', { name: 'Save' });
    save.focus();
    rerender(<TestForm fieldErrors={{}} />);
    expect(document.activeElement).toBe(save);

    rerender(<TestForm fieldErrors={errors} />);
    // The person moves on; a render with the very same answer must not pull them back.
    save.focus();
    rerender(<TestForm fieldErrors={errors} />);
    expect(document.activeElement).toBe(save);
  });
});
