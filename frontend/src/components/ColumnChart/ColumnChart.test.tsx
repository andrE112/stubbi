import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { ColumnChart, roundUp } from './ColumnChart.tsx';

afterEach(cleanup);

describe('roundUp', () => {
  it('keeps small counts exact and rounds larger ones up to 1, 2 or 5 times a power of ten', () => {
    expect(roundUp(0)).toBe(1);
    expect(roundUp(3)).toBe(3);
    expect(roundUp(5)).toBe(5);
    expect(roundUp(6)).toBe(10);
    expect(roundUp(12)).toBe(20);
    expect(roundUp(20)).toBe(20);
    expect(roundUp(41)).toBe(50);
    expect(roundUp(120)).toBe(200);
  });
});

describe('ColumnChart', () => {
  it('names the chart, reads each column out, and lists every number in a table', () => {
    render(
      <ColumnChart
        title="Tickets closed per week"
        labelHeading="Week"
        valueHeading="Tickets closed"
        columns={[
          { label: '26 Oct', fullLabel: 'Week of 26 Oct 2026', value: 0 },
          { label: '2 Nov', fullLabel: 'Week of 2 Nov 2026', value: 4 },
        ]}
      />,
    );

    const chart = screen.getByRole('figure', { name: 'Tickets closed per week' });
    // Each column can be reached with Tab and says what it shows.
    const columns = within(chart).getAllByRole('listitem');
    expect(columns.map((column) => column.tabIndex)).toEqual([0, 0]);
    expect(within(chart).getByText('Week of 2 Nov 2026: 4')).toBeTruthy();
    // The table view.
    const rows = within(chart)
      .getAllByRole('row')
      .map((row) => row.textContent);
    expect(rows).toEqual(['WeekTickets closed', 'Week of 26 Oct 20260', 'Week of 2 Nov 20264']);
  });
});
