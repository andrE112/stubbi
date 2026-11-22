// Integration tests for the admin dashboard's figures, the report for a range of days and
// the CSV export (F-16, F-17): the real app on a random port against the test database.
//
// The tickets are written straight into the database, so each can get the dates and the
// status a test needs. The report tests use March 2001, where no other test's tickets are.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  reportOverviewSchema,
  reportSummarySchema,
  type ReportOverview,
  type TicketPriority,
  type TicketStatus,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import {
  cleanUpTestData,
  createTestCategory,
  createTestGroup,
  createTestUser,
  expectApiError,
  startTestServer,
  trackTicket,
} from '../../test-helpers.ts';
import { buildSeries, stepFor, stepStart } from './reports.service.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

let ada: TestUser; // Admin
let sam: TestUser; // Support
let gina: TestUser; // Support, on tickets through her group only
let idle: TestUser; // Support without any ticket
let rita: TestUser; // Requester
let groupId: number;
let hardware: { id: number; name: string };
let software: { id: number; name: string };

beforeAll(async () => {
  ada = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  sam = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  gina = await createTestUser({ role: 'SUPPORT', fullName: 'Gina Group' });
  idle = await createTestUser({ role: 'SUPPORT', fullName: 'Ida Idle' });
  rita = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  groupId = (await createTestGroup({ name: `Network ${randomUUID()}`, memberIds: [gina.id] })).id;
  hardware = await createTestCategory({ name: `Hardware ${randomUUID()}` });
  software = await createTestCategory({ name: `Software ${randomUUID()}` });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type TicketOptions = {
  title?: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  categoryId?: number;
  assigneeIds?: number[];
  groupIds?: number[];
  createdAt?: string;
  resolvedAt?: string;
  closedAt?: string;
  closeReason?: 'DUPLICATE' | 'INVALID' | 'CANCELLED';
  responseDueAt?: string;
  resolutionDueAt?: string;
  firstRespondedAt?: string;
  rating?: number;
  ratingComment?: string;
  ratedAt?: string;
};

/** Writes a ticket straight into the database, in exactly the state a test needs. */
async function insertTicket(options: TicketOptions = {}) {
  const ticket = await prisma.ticket.create({
    data: {
      title: options.title ?? `Report test ${randomUUID().slice(0, 8)}`,
      description: 'Written by the report tests.',
      status: options.status ?? 'NEW',
      priority: options.priority ?? 'MEDIUM',
      categoryId: options.categoryId ?? hardware.id,
      requesterId: rita.id,
      createdById: rita.id,
      createdAt: options.createdAt ? new Date(options.createdAt) : undefined,
      resolvedAt: options.resolvedAt ? new Date(options.resolvedAt) : undefined,
      closedAt: options.closedAt ? new Date(options.closedAt) : undefined,
      closeReason: options.closeReason,
      responseDueAt: options.responseDueAt ? new Date(options.responseDueAt) : undefined,
      resolutionDueAt: options.resolutionDueAt ? new Date(options.resolutionDueAt) : undefined,
      firstRespondedAt: options.firstRespondedAt ? new Date(options.firstRespondedAt) : undefined,
      rating: options.rating,
      ratingComment: options.ratingComment,
      ratedAt: options.ratedAt ? new Date(options.ratedAt) : undefined,
      assignees: { create: (options.assigneeIds ?? []).map((userId) => ({ userId })) },
      groups: { create: (options.groupIds ?? []).map((id) => ({ groupId: id })) },
    },
  });
  trackTicket(ticket.id);
  return ticket;
}

function get(user: TestUser, path: string) {
  return app.request('GET', path, { token: user.token });
}

async function overview(): Promise<ReportOverview> {
  const response = await get(ada, '/api/reports/overview');
  expect(response.status).toBe(200);
  return reportOverviewSchema.parse(response.body);
}

const MARCH = 'from=2001-03-01&to=2001-03-31';

// ---------------------------------------------------------------------------
// Who may ask
// ---------------------------------------------------------------------------

describe('reports are for admins only', () => {
  const paths = [
    '/api/reports/overview',
    `/api/reports/summary?${MARCH}`,
    `/api/reports/tickets.csv?${MARCH}`,
  ];

  it('refuses Support and requesters', async () => {
    for (const path of paths) {
      expectApiError(await get(sam, path), 403, 'FORBIDDEN');
      expectApiError(await get(rita, path), 403, 'FORBIDDEN');
    }
  });

  it('needs a login', async () => {
    for (const path of paths) {
      expectApiError(await app.request('GET', path), 401, 'UNAUTHENTICATED');
    }
  });
});

// ---------------------------------------------------------------------------
// The overview
// ---------------------------------------------------------------------------

describe('GET /api/reports/overview', () => {
  it('counts the tickets as they stand now', async () => {
    // Other tests' tickets may be around, so everything is compared with "before".
    const before = await overview();

    await insertTicket({ priority: 'HIGH' });
    await insertTicket({ priority: 'HIGH' });
    await insertTicket({
      status: 'IN_PROGRESS',
      priority: 'LOW',
      categoryId: software.id,
      // Sam is on it by name and Gina through her group.
      assigneeIds: [sam.id],
      groupIds: [groupId],
    });
    await insertTicket({ status: 'WAITING_ON_REQUESTER', groupIds: [groupId] });
    // Not active any more: counted by status only.
    await insertTicket({ status: 'RESOLVED', priority: 'URGENT', assigneeIds: [sam.id] });
    await insertTicket({ status: 'CLOSED', priority: 'URGENT', assigneeIds: [sam.id] });

    const after = await overview();

    const grew = (pick: (o: ReportOverview) => number) => pick(after) - pick(before);
    expect(grew((o) => o.byStatus.NEW)).toBe(2);
    expect(grew((o) => o.byStatus.IN_PROGRESS)).toBe(1);
    expect(grew((o) => o.byStatus.WAITING_ON_REQUESTER)).toBe(1);
    expect(grew((o) => o.byStatus.RESOLVED)).toBe(1);
    expect(grew((o) => o.byStatus.CLOSED)).toBe(1);

    // Only the four active tickets count from here on.
    expect(grew((o) => o.activeByPriority.HIGH)).toBe(2);
    expect(grew((o) => o.activeByPriority.LOW)).toBe(1);
    expect(grew((o) => o.activeByPriority.MEDIUM)).toBe(1);
    expect(grew((o) => o.activeByPriority.URGENT)).toBe(0);
    expect(grew((o) => o.unassigned)).toBe(2);

    // The two categories are this test's own, so their numbers are exact.
    const byCategory = (id: number) =>
      after.activeByCategory.find((entry) => entry.category.id === id)?.count;
    expect(byCategory(hardware.id)).toBe(3);
    expect(byCategory(software.id)).toBe(1);

    const workload = (user: TestUser) =>
      after.workload.find((entry) => entry.user.id === user.id)?.active;
    expect(workload(sam)).toBe(1);
    expect(workload(gina)).toBe(2);
    // A Support user without tickets is listed with 0; an admin without tickets is not.
    expect(workload(idle)).toBe(0);
    expect(workload(ada)).toBeUndefined();
    // The busiest first.
    const counts = after.workload.map((entry) => entry.active);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });

  it('counts tickets that are assigned to nobody who can work on them', async () => {
    const before = await overview();
    const gone = await createTestUser({ role: 'SUPPORT', isActive: false, fullName: 'Gus Gone' });
    const emptyGroup = await createTestGroup();

    // Only a deactivated account; only a group without members; and one that still has
    // Sam next to the deactivated account.
    await insertTicket({ assigneeIds: [gone.id] });
    await insertTicket({ groupIds: [emptyGroup.id] });
    await insertTicket({ assigneeIds: [gone.id, sam.id] });

    const after = await overview();
    expect(after.withoutActivePerson - before.withoutActivePerson).toBe(2);
    // They are assigned, so they are not "unassigned", and a deactivated account gets no row.
    expect(after.unassigned).toBe(before.unassigned);
    expect(after.workload.find((entry) => entry.user.id === gone.id)).toBeUndefined();
  });

  it('lists an admin who works on tickets, and counts someone once per ticket', async () => {
    const group = await createTestGroup({ memberIds: [ada.id] });
    // Ada is on this ticket by name and through the group: still one ticket.
    await insertTicket({ assigneeIds: [ada.id], groupIds: [group.id] });

    const adas = (await overview()).workload.find((entry) => entry.user.id === ada.id);
    expect(adas).toEqual({ user: { id: ada.id, fullName: 'Ada Admin' }, active: 1 });
  });
});

// ---------------------------------------------------------------------------
// The report for a range of days
// ---------------------------------------------------------------------------

describe('GET /api/reports/summary', () => {
  beforeAll(async () => {
    // Created on 2 March, replied to after 2 hours, resolved after exactly one day.
    const answered = await insertTicket({
      title: 'Report march A',
      status: 'RESOLVED',
      priority: 'HIGH',
      createdAt: '2001-03-02T08:00:00Z',
      resolvedAt: '2001-03-03T08:00:00Z',
      // High: 4 hours to respond, 1 day to resolve. Answered at 10:00, resolved right at
      // the deadline: both on time.
      responseDueAt: '2001-03-02T12:00:00Z',
      resolutionDueAt: '2001-03-03T08:00:00Z',
      firstRespondedAt: '2001-03-02T10:00:00Z',
      assigneeIds: [sam.id],
      groupIds: [groupId],
      // Rated 5 stars the morning after it was resolved.
      rating: 5,
      ratingComment: 'Quick, thanks',
      ratedAt: '2001-03-03T09:00:00Z',
    });
    await prisma.comment.createMany({
      data: [
        // The requester's own comment and an internal note are no "first reply".
        {
          ticketId: answered.id,
          authorId: rita.id,
          body: 'Any news?',
          createdAt: new Date('2001-03-02T08:30:00Z'),
        },
        {
          ticketId: answered.id,
          authorId: sam.id,
          body: 'Looking.',
          isInternal: true,
          createdAt: new Date('2001-03-02T09:00:00Z'),
        },
        {
          ticketId: answered.id,
          authorId: sam.id,
          body: 'On it.',
          createdAt: new Date('2001-03-02T10:00:00Z'),
        },
      ],
    });
    // Created on 2 March too, closed as a duplicate on the 5th.
    await insertTicket({
      title: '=1+1, "quoted"',
      status: 'CLOSED',
      priority: 'LOW',
      categoryId: software.id,
      createdAt: '2001-03-02T15:00:00Z',
      closedAt: '2001-03-05T09:00:00Z',
      closeReason: 'DUPLICATE',
    });
    // Created on the last day of the range, a second before midnight.
    await insertTicket({ title: 'Report march C', createdAt: '2001-03-31T23:59:59Z' });
    // Created in February, resolved in March: 12 days later.
    await insertTicket({
      title: 'Report february',
      status: 'RESOLVED',
      createdAt: '2001-02-20T12:00:00Z',
      resolvedAt: '2001-03-04T12:00:00Z',
      // Created in February, but rated in March: the rating counts for March.
      rating: 2,
      ratedAt: '2001-03-05T10:00:00Z',
    });
    // Just outside: created at midnight on 1 April (and rated in April, so not counted).
    await insertTicket({
      title: 'Report april',
      createdAt: '2001-04-01T00:00:00Z',
      rating: 1,
      ratedAt: '2001-04-02T10:00:00Z',
    });
  });

  it('counts what was created, resolved and closed in the range, day by day', async () => {
    const response = await get(ada, `/api/reports/summary?${MARCH}`);
    expect(response.status).toBe(200);
    const report = reportSummarySchema.parse(response.body);

    expect(report).toMatchObject({ from: '2001-03-01', to: '2001-03-31', step: 'day' });
    expect(report.totals).toEqual({ created: 3, resolved: 2, closedWithoutSolution: 1 });

    expect(report.series).toHaveLength(31);
    expect(report.series[0]).toEqual({ start: '2001-03-01', created: 0, resolved: 0 });
    expect(report.series[1]).toEqual({ start: '2001-03-02', created: 2, resolved: 0 });
    expect(report.series[2]).toEqual({ start: '2001-03-03', created: 0, resolved: 1 });
    expect(report.series[3]).toEqual({ start: '2001-03-04', created: 0, resolved: 1 });
    expect(report.series[30]).toEqual({ start: '2001-03-31', created: 1, resolved: 0 });

    // First reply: only ticket A has one, 2 hours after it was created.
    expect(report.averages.firstReplyHours).toBe(2);
    // Resolution: 24 hours and 288 hours (12 days), so 156 on average.
    expect(report.averages.resolutionHours).toBe(156);

    expect(report.createdByPriority).toEqual({ LOW: 1, MEDIUM: 1, HIGH: 1, URGENT: 0 });
    expect(report.createdByCategory).toEqual([
      { category: { id: hardware.id, name: hardware.name }, count: 2 },
      { category: { id: software.id, name: software.name }, count: 1 },
    ]);

    // SLA: of the March tickets only A has deadlines, and met both. The February ticket
    // (resolved in March) has none, so it is in neither count.
    expect(report.sla).toEqual({
      response: { onTime: 1, late: 0 },
      resolution: { onTime: 1, late: 0 },
    });

    // Satisfaction: the ratings given in March, whenever the ticket was created.
    expect(report.satisfaction).toEqual({ count: 2, average: 3.5, byStars: [0, 1, 0, 0, 1] });
  });

  it('answers a quiet range with zeros and no averages', async () => {
    const response = await get(ada, '/api/reports/summary?from=1999-01-01&to=1999-01-07');
    const report = reportSummarySchema.parse(response.body);

    expect(report.totals).toEqual({ created: 0, resolved: 0, closedWithoutSolution: 0 });
    expect(report.series).toHaveLength(7);
    expect(report.averages).toEqual({ firstReplyHours: null, resolutionHours: null });
    expect(report.createdByCategory).toEqual([]);
    expect(report.satisfaction).toEqual({ count: 0, average: null, byStars: [0, 0, 0, 0, 0] });
  });

  it('counts by week for a longer range, with the same totals', async () => {
    const response = await get(ada, '/api/reports/summary?from=2001-02-01&to=2001-04-30');
    const report = reportSummarySchema.parse(response.body);

    expect(report.step).toBe('week');
    // 1 February 2001 was a Thursday: its week starts on Monday 29 January.
    expect(report.series[0]!.start).toBe('2001-01-29');
    const sum = (pick: (entry: (typeof report.series)[number]) => number) =>
      report.series.reduce((total, entry) => total + pick(entry), 0);
    expect(sum((entry) => entry.created)).toBe(report.totals.created);
    expect(sum((entry) => entry.resolved)).toBe(report.totals.resolved);
    expect(report.totals.created).toBe(5);
    // The week of Monday 26 February holds 2, 3 and 4 March.
    expect(report.series.find((entry) => entry.start === '2001-02-26')).toEqual({
      start: '2001-02-26',
      created: 2,
      resolved: 2,
    });
  });

  it('refuses a range that makes no sense', async () => {
    const bad = [
      '', // nothing
      '?from=2001-03-01', // no end
      '?from=2001-03-31&to=2001-03-01', // backwards
      '?from=01.03.2001&to=31.03.2001', // not YYYY-MM-DD
      '?from=2001-02-30&to=2001-03-01', // no such day
      '?from=2001-01-01&to=2003-01-02', // more than two years
    ];
    for (const query of bad) {
      expectApiError(await get(ada, `/api/reports/summary${query}`), 400, 'VALIDATION_ERROR');
    }
    // Exactly two years is fine.
    expect((await get(ada, '/api/reports/summary?from=2001-01-01&to=2003-01-01')).status).toBe(200);
  });
});

describe('the steps of the time line', () => {
  it('are days up to a month, weeks up to half a year, months beyond', () => {
    expect(stepFor(1)).toBe('day');
    expect(stepFor(31)).toBe('day');
    expect(stepFor(32)).toBe('week');
    expect(stepFor(183)).toBe('week');
    expect(stepFor(184)).toBe('month');
    expect(stepFor(731)).toBe('month');
  });

  it('start on the day itself, on Monday or on the 1st, in UTC', () => {
    // 14 November 2026 is a Saturday.
    const moment = new Date('2026-11-14T23:30:00Z');
    expect(stepStart(moment, 'day')).toBe('2026-11-14');
    expect(stepStart(moment, 'week')).toBe('2026-11-09');
    expect(stepStart(moment, 'month')).toBe('2026-11-01');
    // A Monday is its own week's start, a Sunday belongs to the Monday before.
    expect(stepStart(new Date('2026-11-09T00:00:00Z'), 'week')).toBe('2026-11-09');
    expect(stepStart(new Date('2026-11-15T12:00:00Z'), 'week')).toBe('2026-11-09');
    // A week can start in the year before.
    expect(stepStart(new Date('2027-01-01T12:00:00Z'), 'week')).toBe('2026-12-28');
  });

  it('cover the whole range, also where nothing happened', () => {
    const series = buildSeries(
      { from: '2026-01-15', to: '2026-03-10' },
      'month',
      [new Date('2026-01-20T10:00:00Z'), new Date('2026-03-01T00:00:00Z')],
      [new Date('2026-03-10T23:59:59Z')],
    );
    expect(series).toEqual([
      { start: '2026-01-01', created: 1, resolved: 0 },
      { start: '2026-02-01', created: 0, resolved: 0 },
      { start: '2026-03-01', created: 1, resolved: 1 },
    ]);
  });
});

// ---------------------------------------------------------------------------
// The CSV export
// ---------------------------------------------------------------------------

describe('GET /api/reports/tickets.csv', () => {
  it('sends the tickets created in the range as a file a spreadsheet can open safely', async () => {
    const response = await get(ada, `/api/reports/tickets.csv?${MARCH}`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="stubbi-tickets-2001-03-01-to-2001-03-31.csv"',
    );

    const bytes = response.body as Uint8Array;
    // The file starts with the UTF-8 mark (EF BB BF), which Excel needs.
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = new TextDecoder().decode(bytes.slice(3)).split('\r\n');

    expect(lines[0]).toBe(
      'Number,Title,Status,Priority,Category,Requester,Assignees,Groups,Created (UTC),' +
        'First reply (UTC),Resolved (UTC),Closed (UTC),Close reason,' +
        'Response due (UTC),Resolution due (UTC),Rating (1-5),Rating comment',
    );
    // The header, the three March tickets (oldest first), and the empty end of the last line.
    expect(lines).toHaveLength(5);

    const group = await prisma.group.findUniqueOrThrow({ where: { id: groupId } });
    expect(lines[1]).toMatch(
      new RegExp(
        `^\\d+,Report march A,Resolved,High,${hardware.name},Rita Requester,Sam Support,` +
          `${group.name},2001-03-02 08:00,2001-03-02 10:00,2001-03-03 08:00,,,` +
          `2001-03-02 12:00,2001-03-03 08:00,5,"Quick, thanks"$`,
      ),
    );
    // A title that looks like a formula, with a comma and quotes: defused and quoted.
    expect(lines[2]).toMatch(
      new RegExp(
        `^\\d+,"'=1\\+1, ""quoted""",Closed,Low,${software.name},Rita Requester,,,` +
          `2001-03-02 15:00,,,2001-03-05 09:00,Duplicate,,,,$`,
      ),
    );
    expect(lines[3]).toMatch(/^\d+,Report march C,New,Medium,.*,2001-03-31 23:59,,,,,,,,$/);
  });

  it('lists several people and groups in the order they were assigned', async () => {
    // May 2001 has only this ticket. Sam was assigned before Ida, the group "Zulu" before
    // the earlier-made group: the order of assignment wins over names and ids.
    const ticket = await insertTicket({ title: 'Report may', createdAt: '2001-05-10T08:00:00Z' });
    const zulu = await createTestGroup({ name: `Zulu ${randomUUID()}` });
    await prisma.ticketAssignee.createMany({
      data: [
        { ticketId: ticket.id, userId: idle.id, assignedAt: new Date('2001-05-10T10:00:00Z') },
        { ticketId: ticket.id, userId: sam.id, assignedAt: new Date('2001-05-10T09:00:00Z') },
      ],
    });
    await prisma.ticketGroup.createMany({
      data: [
        { ticketId: ticket.id, groupId, assignedAt: new Date('2001-05-10T10:00:00Z') },
        { ticketId: ticket.id, groupId: zulu.id, assignedAt: new Date('2001-05-10T09:00:00Z') },
      ],
    });
    const network = await prisma.group.findUniqueOrThrow({ where: { id: groupId } });

    const response = await get(ada, '/api/reports/tickets.csv?from=2001-05-01&to=2001-05-31');
    expect(response.status).toBe(200);
    const lines = new TextDecoder().decode((response.body as Uint8Array).slice(3)).split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain(`,Sam Support; Ida Idle,${zulu.name}; ${network.name},`);
  });

  it('refuses a range that makes no sense', async () => {
    expectApiError(
      await get(ada, '/api/reports/tickets.csv?from=2001-03-31&to=2001-03-01'),
      400,
      'VALIDATION_ERROR',
    );
  });
});
