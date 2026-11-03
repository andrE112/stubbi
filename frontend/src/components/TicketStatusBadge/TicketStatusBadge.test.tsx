import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { TicketStatus } from '@stubbi/shared';
import { TicketStatusBadge } from './TicketStatusBadge.tsx';

afterEach(cleanup);

/** The CSS classes of a status's badge; the colour comes from the tone class. */
function classesOf(status: TicketStatus, label: string): string {
  render(<TicketStatusBadge status={status} />);
  const className = screen.getByText(label).className;
  cleanup();
  return className;
}

describe('TicketStatusBadge', () => {
  it('gives the statuses that are easy to mix up different colours', () => {
    const fresh = classesOf('NEW', 'New');
    const waiting = classesOf('WAITING_ON_REQUESTER', 'Waiting on requester');
    const inProgress = classesOf('IN_PROGRESS', 'In progress');
    const closed = classesOf('CLOSED', 'Closed');

    expect(fresh).not.toBe(waiting);
    expect(closed).not.toBe(inProgress);
  });
});
