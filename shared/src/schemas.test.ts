import { describe, expect, it } from 'vitest';
import { apiErrorSchema, healthResponseSchema, ROLES, TICKET_STATUSES } from './index.ts';

describe('shared schemas', () => {
  it('lists the three roles', () => {
    expect(ROLES).toEqual(['REQUESTER', 'SUPPORT', 'ADMIN']);
  });

  it('lists the five ticket statuses in lifecycle order', () => {
    expect(TICKET_STATUSES).toEqual([
      'NEW',
      'IN_PROGRESS',
      'WAITING_ON_REQUESTER',
      'RESOLVED',
      'CLOSED',
    ]);
  });

  it('accepts a valid health response and rejects an invalid one', () => {
    expect(healthResponseSchema.safeParse({ status: 'ok', database: 'ok' }).success).toBe(true);
    expect(healthResponseSchema.safeParse({ status: 'fine' }).success).toBe(false);
  });

  it('describes the API error shape', () => {
    const body = { error: { code: 'NOT_FOUND', message: 'Ticket not found.' } };
    expect(apiErrorSchema.parse(body)).toEqual(body);
  });
});
