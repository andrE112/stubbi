import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { LineChart, axisIndexes } from './LineChart.tsx';
import type { LinePoint } from './LineChart.tsx';

afterEach(cleanup);

const points: LinePoint[] = [
  { label: '1 Nov', fullLabel: '1 Nov 2026', values: [2, 0] },
  { label: '2 Nov', fullLabel: '2 Nov 2026', values: [5, 3] },
  { label: '3 Nov', fullLabel: '3 Nov 2026', values: [1, 4] },
];

const TITLE = 'Tickets created and resolved per day';

function renderChart() {
  render(
    <LineChart title={TITLE} series={['Created', 'Resolved']} points={points} labelHeading="Day" />,
  );
  return screen.getByRole('group', { name: /^Tickets created and resolved per day/ });
}

describe('LineChart', () => {
  it('names the chart and its lines in a legend', () => {
    renderChart();

    const chart = within(screen.getByRole('figure', { name: TITLE }));
    const legend = chart.getAllByRole('list')[0]!;
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Created', 'Resolved']);
  });

  it('draws one line per series on a scale from 0 to a round top', () => {
    const { container } = render(
      <LineChart title="T" series={['Created', 'Resolved']} points={points} labelHeading="Day" />,
    );

    const lines = [...container.querySelectorAll('polyline')].map((line) =>
      line.getAttribute('points'),
    );
    // Left to right 0, 50, 100; top to bottom 0 (the top value, 5) to 100 (zero).
    expect(lines).toEqual(['0,60 50,0 100,80', '0,100 50,40 100,20']);
  });

  it('has every number in a table too', () => {
    renderChart();

    const rows = screen.getAllByRole('row', { hidden: true }).map((row) => row.textContent);
    expect(rows).toEqual(['DayCreatedResolved', '1 Nov 202620', '2 Nov 202653', '3 Nov 202614']);
  });

  it('shows the numbers of the step under the pointer, and hides them when it leaves', () => {
    const plot = renderChart();
    // jsdom has no layout: tell it how wide the plot is.
    plot.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect;
    expect(screen.getByRole('status').textContent).toBe('');

    // A little right of the middle: the nearest step is the second one.
    fireEvent.pointerMove(plot, { clientX: 215 });
    expect(screen.getByRole('status').textContent).toBe('2 Nov 2026: 5 Created, 3 Resolved');

    // Far beyond the right edge: the last step, never one that doesn't exist.
    fireEvent.pointerMove(plot, { clientX: 500 });
    expect(screen.getByRole('status').textContent).toBe('3 Nov 2026: 1 Created, 4 Resolved');

    fireEvent.pointerLeave(plot, { pointerType: 'mouse' });
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('on a touch screen a tap picks the step under the finger, and it stays when lifted', () => {
    const plot = renderChart();
    plot.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect;

    // A tap moves no pointer: it goes down, and "leaves" when the finger is lifted.
    fireEvent.pointerDown(plot, { clientX: 100, pointerType: 'touch' });
    fireEvent.pointerLeave(plot, { pointerType: 'touch' });
    expect(screen.getByRole('status').textContent).toMatch(/^1 Nov 2026/);

    // A mouse that leaves takes the numbers with it.
    fireEvent.pointerLeave(plot, { pointerType: 'mouse' });
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('can be read with the keyboard: focus shows the newest step, the arrows move', () => {
    const plot = renderChart();

    fireEvent.focus(plot);
    expect(screen.getByRole('status').textContent).toMatch(/^3 Nov 2026/);

    fireEvent.keyDown(plot, { key: 'ArrowLeft' });
    expect(screen.getByRole('status').textContent).toMatch(/^2 Nov 2026/);
    fireEvent.keyDown(plot, { key: 'Home' });
    expect(screen.getByRole('status').textContent).toMatch(/^1 Nov 2026/);
    // Already at the start: stays there.
    fireEvent.keyDown(plot, { key: 'ArrowLeft' });
    expect(screen.getByRole('status').textContent).toMatch(/^1 Nov 2026/);
    fireEvent.keyDown(plot, { key: 'End' });
    expect(screen.getByRole('status').textContent).toMatch(/^3 Nov 2026/);

    fireEvent.blur(plot);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('draws nothing for no steps at all', () => {
    const { container } = render(
      <LineChart title="T" series={['Created']} points={[]} labelHeading="Day" />,
    );
    expect(container.firstChild).toBeNull();
  });
});

describe('axisIndexes', () => {
  it('labels every step when there are few, else about five with the first and the last', () => {
    expect(axisIndexes(1)).toEqual([0]);
    expect(axisIndexes(4)).toEqual([0, 1, 2, 3]);
    expect(axisIndexes(31)).toEqual([0, 8, 15, 23, 30]);
    expect(axisIndexes(7)).toEqual([0, 2, 3, 5, 6]);
  });
});
