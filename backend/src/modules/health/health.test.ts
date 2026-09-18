// Integration tests for the health endpoint and the shared error-handling middleware:
// they start the real app on a random port and call it with fetch (docs/architecture.md
// §11 testing strategy).
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { apiErrorSchema, healthResponseSchema } from '@stubbi/shared';
import { createApp } from '../../app.ts';
import { prisma } from '../../db.ts';

let baseUrl: string;
let server: Server;

beforeAll(() => {
  // Port 0 asks the OS for a free port, so tests never collide with a running dev server.
  server = createApp().listen(0);
  const address = server.address() as AddressInfo;
  baseUrl = `http://localhost:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

describe('GET /api/health', () => {
  it('returns 200 with status ok when the database is reachable', async () => {
    const res = await fetch(`${baseUrl}/api/health`);

    expect(res.status).toBe(200);
    expect(res.headers.get('x-request-id')).toBeTruthy();
    // One helmet header is enough to prove helmet() is wired up.
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const body = healthResponseSchema.parse(await res.json());
    expect(body).toEqual({ status: 'ok', database: 'ok' });
  });

  it('returns 503 when the database is unreachable', async () => {
    const spy = vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('connection lost'));

    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(503);

    const body = healthResponseSchema.parse(await res.json());
    expect(body).toEqual({ status: 'error', database: 'unreachable' });

    spy.mockRestore();
  });
});

describe('errors shared by every /api route', () => {
  it('returns 404 NOT_FOUND for an unknown /api route', async () => {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    expect(res.status).toBe(404);

    const body = apiErrorSchema.parse(await res.json());
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.message).toBe('No route for GET /api/does-not-exist.');
  });

  it('returns 413 PAYLOAD_TOO_LARGE for a JSON body over the 100 KB limit', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'x'.repeat(200_000) }),
    });
    expect(res.status).toBe(413);

    const body = apiErrorSchema.parse(await res.json());
    expect(body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns 400 VALIDATION_ERROR for a malformed JSON body', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{ this is not valid json',
    });
    expect(res.status).toBe(400);

    const body = apiErrorSchema.parse(await res.json());
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });
});
