import { describe, expect, it } from 'vitest';
import {
  changeStatusRequestSchema,
  createTicketRequestSchema,
  ticketListQuerySchema,
  ticketTitleSchema,
} from './index.ts';

describe('ticket list query', () => {
  it('turns one status or several into a list', () => {
    expect(ticketListQuerySchema.parse({ status: 'NEW' }).status).toEqual(['NEW']);
    expect(ticketListQuerySchema.parse({ status: ['NEW', 'CLOSED'] }).status).toEqual([
      'NEW',
      'CLOSED',
    ]);
    expect(ticketListQuerySchema.parse({}).status).toBeUndefined();
  });

  it('applies the defaults: first page, newest first', () => {
    expect(ticketListQuerySchema.parse({})).toMatchObject({
      page: 1,
      pageSize: 20,
      sort: 'createdAt',
      order: 'desc',
    });
  });

  it('refuses a sort column outside the allow-list', () => {
    expect(ticketListQuerySchema.safeParse({ sort: 'passwordHash' }).success).toBe(false);
  });

  it('understands the assignee shortcuts and numbers', () => {
    expect(ticketListQuerySchema.parse({ assignee: 'me' }).assignee).toBe('me');
    expect(ticketListQuerySchema.parse({ assignee: 'none' }).assignee).toBe('none');
    expect(ticketListQuerySchema.parse({ assignee: '7' }).assignee).toBe(7);
    expect(ticketListQuerySchema.safeParse({ assignee: 'someone' }).success).toBe(false);
  });

  it('accepts calendar days and refuses anything else', () => {
    expect(ticketListQuerySchema.parse({ createdFrom: '2026-11-03' }).createdFrom).toBe(
      '2026-11-03',
    );
    expect(ticketListQuerySchema.safeParse({ createdFrom: '03.11.2026' }).success).toBe(false);
  });

  it('turns repeated category ids into numbers', () => {
    expect(ticketListQuerySchema.parse({ categoryId: ['2', '5'] }).categoryId).toEqual([2, 5]);
  });
});

describe('creating a ticket', () => {
  const valid = { title: 'Printer offline', description: 'Floor 2 printer.', categoryId: 1 };

  it('defaults the priority to MEDIUM', () => {
    expect(createTicketRequestSchema.parse(valid).priority).toBe('MEDIUM');
  });

  it('keeps a priority the requester picked', () => {
    expect(createTicketRequestSchema.parse({ ...valid, priority: 'HIGH' }).priority).toBe('HIGH');
  });

  it('allows line breaks in the description', () => {
    const parsed = createTicketRequestSchema.parse({ ...valid, description: 'Line one\nLine two' });
    expect(parsed.description).toBe('Line one\nLine two');
  });

  it('refuses a NUL byte in the description', () => {
    expect(
      createTicketRequestSchema.safeParse({ ...valid, description: 'bad\0text' }).success,
    ).toBe(false);
  });
});

describe('ticket titles', () => {
  it('trims and checks the length', () => {
    expect(ticketTitleSchema.parse('  Printer offline  ')).toBe('Printer offline');
    expect(ticketTitleSchema.safeParse('Hi').success).toBe(false);
    expect(ticketTitleSchema.safeParse('x'.repeat(151)).success).toBe(false);
  });

  it('refuses line breaks and other control characters', () => {
    expect(ticketTitleSchema.safeParse('Printer\noffline').success).toBe(false);
  });
});

describe('changing a status', () => {
  it('trims the comment and refuses an empty one', () => {
    expect(
      changeStatusRequestSchema.parse({ status: 'RESOLVED', comment: '  Replaced toner.  ' })
        .comment,
    ).toBe('Replaced toner.');
    expect(
      changeStatusRequestSchema.safeParse({ status: 'RESOLVED', comment: '   ' }).success,
    ).toBe(false);
  });
});

describe('IDs', () => {
  it('refuses numbers too large for the database', () => {
    const tooBig = 3_000_000_000;
    expect(ticketListQuerySchema.safeParse({ categoryId: String(tooBig) }).success).toBe(false);
    expect(ticketListQuerySchema.safeParse({ assignee: String(tooBig) }).success).toBe(false);
    expect(
      createTicketRequestSchema.safeParse({
        title: 'A valid title',
        description: 'Text',
        categoryId: tooBig,
      }).success,
    ).toBe(false);
  });
});
