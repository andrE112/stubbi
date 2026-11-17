import { describe, expect, it } from 'vitest';
import { concernsPage } from './useLiveUpdates.ts';

describe('concernsPage', () => {
  it('a changed ticket concerns the dashboard, the ticket list and its own page only', () => {
    const event = { type: 'ticket.changed', ticketId: 42 } as const;
    expect(concernsPage(event, '/')).toBe(true);
    expect(concernsPage(event, '/tickets')).toBe(true);
    expect(concernsPage(event, '/tickets/42')).toBe(true);
    expect(concernsPage(event, '/tickets/420')).toBe(false);
    expect(concernsPage(event, '/tickets/7')).toBe(false);
    expect(concernsPage(event, '/tickets/new')).toBe(false);
    expect(concernsPage(event, '/groups')).toBe(false);
    expect(concernsPage(event, '/admin/reports')).toBe(false);
  });

  it('a notification concerns every page, because of the bell', () => {
    const event = { type: 'notification', ticketId: 42 } as const;
    for (const path of ['/', '/tickets', '/tickets/7', '/profile', '/admin/users']) {
      expect(concernsPage(event, path)).toBe(true);
    }
  });
});
