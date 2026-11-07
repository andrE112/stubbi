import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Table, nextSort } from './Table.tsx';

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

  it('makes a column with a sort key a button, and marks the sorted one', () => {
    const sorted: string[] = [];
    render(
      <Table
        caption="Things"
        columns={[{ label: 'Name', sortKey: 'name' }, { label: 'Size', sortKey: 'size' }, 'Notes']}
        sort={{ key: 'size', order: 'desc' }}
        onSort={(key) => sorted.push(key)}
      >
        <tr>
          <td>A</td>
          <td>1</td>
          <td>-</td>
        </tr>
      </Table>,
    );
    expect(screen.getByRole('columnheader', { name: 'Size' }).getAttribute('aria-sort')).toBe(
      'descending',
    );
    expect(screen.getByRole('columnheader', { name: 'Name' }).getAttribute('aria-sort')).toBe(
      'none',
    );
    // A plain heading is no button and has no aria-sort.
    expect(screen.getByRole('columnheader', { name: 'Notes' }).hasAttribute('aria-sort')).toBe(
      false,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(sorted).toEqual(['name']);
  });

  it('turns the order around on the same column, and starts ascending on another', () => {
    expect(nextSort({ key: 'size', order: 'desc' }, 'size')).toEqual({ key: 'size', order: 'asc' });
    expect(nextSort({ key: 'size', order: 'asc' }, 'size')).toEqual({ key: 'size', order: 'desc' });
    expect(nextSort({ key: 'size', order: 'desc' }, 'name')).toEqual({ key: 'name', order: 'asc' });
  });
});
