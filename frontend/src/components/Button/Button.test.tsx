import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Button } from './Button.tsx';

// @testing-library/react only auto-registers this cleanup when it detects
// global test hooks (e.g. Jest). We import `describe`/`it` explicitly from
// vitest instead of using Vitest's globals, so we register it ourselves —
// otherwise each test's rendered output would pile up in the document.
afterEach(cleanup);

describe('Button', () => {
  it('renders its children', () => {
    render(<Button>Save</Button>);

    expect(screen.getByText('Save')).toBeTruthy();
  });

  it('calls onClick when clicked', () => {
    const handleClick = vi.fn();
    render(<Button onClick={handleClick}>Save</Button>);

    fireEvent.click(screen.getByText('Save'));

    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});
