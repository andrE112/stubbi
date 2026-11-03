import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Dialog } from './Dialog.tsx';

afterEach(cleanup);

// Holds the `open` state the way a page would, so the tests see the dialog react to it.
function Example() {
  const [open, setOpen] = useState(true);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open the dialog
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Edit thing">
        {/* Forms have hidden fields first; the focus must skip them. */}
        <input type="hidden" name="intent" value="update" />
        <label htmlFor="name">Name</label>
        <input id="name" />
      </Dialog>
    </>
  );
}

describe('Dialog', () => {
  it('is named by its title and holds its content while open', () => {
    render(<Example />);

    const dialog = screen.getByRole('dialog', { name: 'Edit thing' });
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(screen.getByLabelText('Name')).toBeTruthy();
  });

  it('moves the focus to its first form field', () => {
    render(<Example />);

    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
  });

  it('is not shown while open is false', () => {
    render(
      <Dialog open={false} onClose={() => {}} title="Hidden">
        <p>Secret content</p>
      </Dialog>,
    );

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes when Escape is pressed', () => {
    render(<Example />);
    const dialog = screen.getByRole('dialog');

    // In a real browser, pressing Escape makes the browser send a "cancel" event to the
    // open dialog. jsdom has no browser behind it, so the test sends that event itself.
    // fireEvent returns false when a handler called preventDefault(), which Dialog does
    // so that it, not the browser, decides how the dialog closes.
    const notPrevented = fireEvent(dialog, new Event('cancel', { cancelable: true }));

    expect(notPrevented).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes with the close button, which has an accessible name', () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Edit thing">
        <p>Content</p>
      </Dialog>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('can be opened again after it was closed', () => {
    render(<Example />);

    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open the dialog' }));
    expect(screen.getByRole('dialog', { name: 'Edit thing' })).toBeTruthy();
  });
});
