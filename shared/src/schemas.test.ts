import { describe, expect, it } from 'vitest';
import {
  apiErrorSchema,
  categoryNameSchema,
  fullNameSchema,
  healthResponseSchema,
  ROLES,
  TICKET_STATUSES,
} from './index.ts';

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

describe('names', () => {
  it('rejects a name containing a control character', () => {
    // PostgreSQL refuses a NUL byte, so catching it here gives a clear message
    // instead of an unexplained server error.
    expect(fullNameSchema.safeParse('Ada\u0000Admin').success).toBe(false);
    expect(categoryNameSchema.safeParse('Hard\nware').success).toBe(false);
  });

  it('accepts ordinary names, including accents and punctuation', () => {
    expect(fullNameSchema.parse('  Ada Admin  ')).toBe('Ada Admin');
    expect(fullNameSchema.safeParse("Zoë O'Brien-Smith").success).toBe(true);
    expect(categoryNameSchema.parse(' Account & access ')).toBe('Account & access');
  });
});
