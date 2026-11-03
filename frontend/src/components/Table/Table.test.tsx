import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { Table } from './Table.tsx';

afterEach(cleanup);

describe('Table', () => {
  it('is a table named by its caption, with column headings and the given rows', () => {
    render(
      <Table caption="Users" columns={['Name', 'Email']}>
        <tr>
          <td>Ada</td>
          <td>ada@example.com</td>
        </tr>
      </Table>,
    );

    const table = screen.getByRole('table', { name: 'Users' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Name', 'Email']);
    expect(within(table).getByRole('cell', { name: 'ada@example.com' })).toBeTruthy();
  });

  it('shows the empty message instead of rows when there is nothing to list', () => {
    render(
      <Table caption="Users" columns={['Name', 'Email']} isEmpty emptyMessage="No users found.">
        <tr>
          <td>Never shown</td>
        </tr>
      </Table>,
    );

    expect(screen.getByText('No users found.')).toBeTruthy();
    expect(screen.queryByText('Never shown')).toBeNull();
  });
});
