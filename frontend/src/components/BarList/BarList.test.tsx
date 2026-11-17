import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { BarList } from './BarList.tsx';

afterEach(cleanup);

describe('BarList', () => {
  it('prints every number next to its label, under the title of the chart', () => {
    render(
      <BarList
        title="Active tickets by priority"
        items={[
          { key: 'URGENT', label: 'Urgent', value: 2 },
          { key: 'HIGH', label: 'High', value: 8 },
          { key: 'LOW', label: 'Low', value: 0 },
        ]}
      />,
    );

    const chart = within(screen.getByRole('figure', { name: 'Active tickets by priority' }));
    expect(chart.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'Urgent2',
      'High8',
      'Low0',
    ]);
  });

  it('draws each bar as its share of the longest one', () => {
    const { container } = render(
      <BarList
        title="Tickets"
        items={[
          { key: 'a', label: 'A', value: 2 },
          { key: 'b', label: 'B', value: 8 },
          { key: 'c', label: 'C', value: 0 },
        ]}
      />,
    );

    const shares = [...container.querySelectorAll<HTMLElement>('[aria-hidden="true"]')].map((bar) =>
      bar.style.getPropertyValue('--share'),
    );
    expect(shares).toEqual(['0.25', '1', '0']);
  });

  it('says so when there is nothing to show', () => {
    render(<BarList title="By category" items={[]} emptyText="There are no active tickets." />);

    expect(screen.getByText('There are no active tickets.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
