import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Select } from './Select.tsx';

afterEach(cleanup);

describe('Select', () => {
  it('connects the label to the dropdown and lists the options', () => {
    render(
      <Select id="role" label="Role" defaultValue="SUPPORT">
        <option value="REQUESTER">Requester</option>
        <option value="SUPPORT">Support</option>
      </Select>,
    );

    const select = screen.getByLabelText('Role') as HTMLSelectElement;
    expect(select.value).toBe('SUPPORT');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Requester',
      'Support',
    ]);
  });

  it('shows an error and marks the dropdown as invalid', () => {
    render(
      <Select id="role" label="Role" error="Pick a role.">
        <option value="REQUESTER">Requester</option>
      </Select>,
    );

    const select = screen.getByLabelText('Role');
    expect(screen.getByText('Pick a role.')).toBeTruthy();
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(select.getAttribute('aria-describedby')).toBe('role-error');
  });
});
