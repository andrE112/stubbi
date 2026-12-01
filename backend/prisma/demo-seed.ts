// Demo data for the laptop demo and the thesis defence (docs/roadmap.md Step 10): a small,
// realistic company, "Brightwater Logistics", with ~25 people, three teams, ~120 tickets
// from the last 90 days and a knowledge base. Run with:
//
//   npm run db:seed:demo -w @stubbi/backend              (an empty database)
//   npm run db:seed:demo -w @stubbi/backend -- --reset   (replaces everything that is there)
//   npm run db:seed:demo -w @stubbi/backend -- --if-empty (only when the database is empty;
//                                                         the Docker demo runs this on start)
//
// The texts live in demo-data.ts; this file turns them into database rows. The dates are
// counted back from the moment the script runs, so the demo always looks current. A fixed
// "random" sequence makes every run produce the same tickets.
//
// The tickets are not created through the API (that would send hundreds of emails and stamp
// everything with today's date). Instead, each ticket's story is played through small
// functions below (create, start, comment, change status, rate...) that write the same rows
// the tickets service writes for those steps: the history entry, the comment, the
// "who resolved it" records and the notifications. When the rules in tickets.service.ts or
// notifications.events.ts change, the matching function here should change with them.
import {
  AUTO_CLOSE_AFTER_DAYS,
  DEFAULT_SLA_TARGETS,
  TICKET_PRIORITIES,
  dueDates,
  slaState,
  twoFactorRequiredFor,
} from '@stubbi/shared';
import type { NotificationType, TicketPriority, TicketStatus } from '@stubbi/shared';
import { prisma } from '../src/db.ts';
import { hashPassword } from '../src/lib/password.ts';
import { encryptSecret } from '../src/lib/secret-box.ts';
import { deleteStoredFiles } from '../src/lib/uploads.ts';
import type { Prisma } from '../src/generated/prisma/client.ts';
import {
  ARTICLES,
  CANCEL_TEXTS,
  CATEGORIES,
  CATEGORY_SLA,
  COMPANY,
  INVALID_TEXTS,
  PEOPLE,
  PLACES,
  RATING_COMMENTS,
  REOPEN_TEXTS,
  REQUESTER_FOLLOW_UPS,
  STAFF_FOLLOW_UPS,
  STORIES,
  TEAMS,
  THANKS,
} from './demo-data.ts';
import type { DemoPerson, DemoStory, DemoTeam } from './demo-data.ts';

// The same password and two-factor key as the normal seed (prisma/seed.ts and README).
const DEMO_PASSWORD = 'Stubbi!Demo1';
const DEMO_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
/** The normal seed's accounts: a database with only these in it counts as empty. */
const SEED_EMAILS = ['admin@stubbi.local', 'support@stubbi.local', 'requester@stubbi.local'];

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** "Now", to the minute. Every date in the demo is counted back from it. */
const NOW = Math.floor(Date.now() / MINUTE) * MINUTE;

// ---------------------------------------------------------------------------
// A fixed sequence of "random" numbers (the mulberry32 generator): the same start value
// gives the same numbers every time, so every reset produces exactly the same demo.
// ---------------------------------------------------------------------------

let seed = 20261122;
function random(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** A number between `low` and `high`. */
const between = (low: number, high: number) => low + random() * (high - low);
/** True with this probability (0.3 = in 30 % of the cases). */
const chance = (probability: number) => random() < probability;
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
/** A moment rounded to the whole minute, as people would see it. */
const toMinute = (moment: number) => Math.round(moment / MINUTE) * MINUTE;

// ---------------------------------------------------------------------------
// Safety: never overwrite real data by accident
// ---------------------------------------------------------------------------

/** What is in the database already. Only the normal seed's accounts count as empty. */
async function countExisting(): Promise<{ tickets: number; otherUsers: number }> {
  const tickets = await prisma.ticket.count();
  const otherUsers = await prisma.user.count({ where: { email: { notIn: SEED_EMAILS } } });
  return { tickets, otherUsers };
}

async function checkSafeToRun(reset: boolean): Promise<boolean> {
  const { tickets, otherUsers } = await countExisting();
  if (tickets === 0 && otherUsers === 0) return true;
  if (reset) {
    console.log(`--reset: deleting ${tickets} tickets and all other data first.`);
    return true;
  }
  console.error(
    [
      `This database already has data (${tickets} tickets, ${otherUsers} accounts besides the demo accounts).`,
      'The demo data replaces EVERYTHING in it. To do that, run it again with --reset:',
      '',
      '  npm run db:seed:demo -w @stubbi/backend -- --reset',
      '',
      '--reset deletes all accounts, tickets, comments, history, uploaded files, notifications,',
      'groups, categories, knowledge base articles and the audit log, and sets the SLA targets',
      "back to the demo's (the defaults, plus own times for three categories). It cannot be undone.",
    ].join('\n'),
  );
  return false;
}

/** Empties every table (except the migrations) and deletes the uploaded files. */
async function deleteEverything(): Promise<void> {
  const files = await prisma.attachment.findMany({ select: { storageKey: true } });
  // TRUNCATE empties tables at once; RESTART IDENTITY starts the ids at 1 again, so the
  // demo's tickets are always #1 to #120. CASCADE includes the rows that point at them.
  await prisma.$executeRawUnsafe(`
    TRUNCATE "Notification", "TicketOutcomeMember", "TicketGroup", "TicketAssignee",
      "Attachment", "TicketEvent", "Comment", "Ticket", "Article", "GroupJoinRequest",
      "GroupMember", "Category", "Group", "AuditLog", "RefreshToken", "RecoveryCode",
      "LoginChallenge", "User"
    RESTART IDENTITY CASCADE`);
  await deleteStoredFiles(files.map((file) => file.storageKey));
}

// ---------------------------------------------------------------------------
// People, teams, categories, SLA targets, articles
// ---------------------------------------------------------------------------

type Person = DemoPerson & { id: number };
type Team = DemoTeam & { id: number; memberIds: number[] };
type Category = { id: number; name: string; team: Team | null };

async function createPeople(): Promise<Map<string, Person>> {
  // Hashing is deliberately slow (ADR-006), so it is done once for everybody.
  const passwordHash = hashPassword(DEMO_PASSWORD);
  const totpSecret = encryptSecret(DEMO_TOTP_SECRET);
  const joined = new Date(NOW - 400 * DAY);
  const people = PEOPLE.map((person, index) => ({ ...person, id: index + 1 }));

  await prisma.user.createMany({
    data: people.map((person) => ({
      id: person.id,
      email: person.email,
      fullName: person.fullName,
      role: person.role,
      passwordHash,
      mustChangePassword: person.mustChangePassword ?? false,
      // Support and Admin log in with a code (ADR-010), using the documented demo key.
      ...(twoFactorRequiredFor(person.role)
        ? { totpSecret, totpEnabledAt: joined }
        : { totpSecret: null, totpEnabledAt: null }),
      createdAt: joined,
      updatedAt: joined,
    })),
  });
  return new Map(people.map((person) => [person.key, person]));
}

async function createTeams(people: Map<string, Person>): Promise<Map<string, Team>> {
  const teams = TEAMS.map((team, index) => ({
    ...team,
    id: index + 1,
    memberIds: team.members.map((key) => people.get(key)!.id),
  }));
  await prisma.group.createMany({
    data: teams.map((team) => ({ id: team.id, name: team.name })),
  });
  await prisma.groupMember.createMany({
    data: teams.flatMap((team) => team.memberIds.map((userId) => ({ groupId: team.id, userId }))),
  });
  return new Map(teams.map((team) => [team.key, team]));
}

async function createCategories(teams: Map<string, Team>): Promise<Map<string, Category>> {
  const categories = CATEGORIES.map((category, index) => ({
    id: index + 1,
    name: category.name,
    team: category.team ? teams.get(category.team)! : null,
  }));
  await prisma.category.createMany({
    data: categories.map((category) => ({
      id: category.id,
      name: category.name,
      teamId: category.team?.id ?? null,
    })),
  });
  return new Map(categories.map((category) => [category.name, category]));
}

/**
 * The SLA targets: the default table back to the defaults, and the demo categories' own
 * tables (ADR-013). The deadlines below are worked out from the same times.
 */
async function resetSlaTargets(categories: Map<string, Category>): Promise<void> {
  for (const priority of TICKET_PRIORITIES) {
    const target = DEFAULT_SLA_TARGETS[priority];
    await prisma.slaTarget.upsert({
      where: { priority },
      update: target,
      create: { priority, ...target },
    });
  }
  // The categories were just created, so they have no own tables yet.
  await prisma.categorySlaTarget.createMany({
    data: Object.entries(CATEGORY_SLA).flatMap(([name, table]) =>
      TICKET_PRIORITIES.map((priority) => ({
        categoryId: categories.get(name)!.id,
        priority,
        ...table[priority],
      })),
    ),
  });
}

/** The times a ticket of this priority in this category gets: its own table or the default. */
function slaTimes(priority: TicketPriority, categoryName: string) {
  return CATEGORY_SLA[categoryName]?.[priority] ?? DEFAULT_SLA_TARGETS[priority];
}

type ArticleLink = { id: number; title: string };

async function createArticles(
  people: Map<string, Person>,
  categories: Map<string, Category>,
): Promise<Map<string, ArticleLink>> {
  const rows = ARTICLES.map((article, index) => {
    const createdAt = new Date(NOW - between(100, 300) * DAY);
    const authorId = people.get(article.author)!.id;
    return {
      id: index + 1,
      title: article.title,
      body: article.body,
      categoryId: categories.get(article.category)!.id,
      isPublished: article.isPublished ?? true,
      isInternal: article.isInternal ?? false,
      createdById: authorId,
      updatedById: authorId,
      createdAt,
      updatedAt: new Date(createdAt.getTime() + between(0, 60) * DAY),
    };
  });
  await prisma.article.createMany({ data: rows });
  return new Map(ARTICLES.map((article, index) => [article.key, rows[index]!]));
}

// ---------------------------------------------------------------------------
// Planning the tickets: which story, which ending, whose, and when
// ---------------------------------------------------------------------------

/** How a ticket's story ends (its status now). */
type Ending =
  | 'new-queue' // NEW, waiting in its team's queue
  | 'new-unassigned' // NEW, in a category without a team: nobody's yet
  | 'new-assigned' // NEW, given to a person who hasn't started
  | 'in-progress'
  | 'in-progress-reopened' // resolved once, sent back by the requester, being worked on
  | 'waiting' // WAITING_ON_REQUESTER: Support asked a question
  | 'resolved' // RESOLVED in the last days: the requester can still confirm or reopen
  | 'closed-confirmed' // solved, the requester confirmed it
  | 'closed-auto' // solved, closed by the system 7 days later
  | 'closed-reopened' // solved, reopened once, solved again and confirmed
  | 'closed-duplicate'
  | 'closed-invalid'
  | 'closed-cancelled';

/** How many tickets end which way. 120 in all. */
const ENDINGS: [Ending, number][] = [
  ['new-queue', 6],
  ['new-unassigned', 3],
  ['new-assigned', 2],
  ['in-progress', 9],
  ['in-progress-reopened', 1],
  ['waiting', 6],
  ['resolved', 6],
  ['closed-confirmed', 42],
  ['closed-auto', 34],
  ['closed-reopened', 3],
  ['closed-duplicate', 3],
  ['closed-invalid', 2],
  ['closed-cancelled', 3],
];

/**
 * Some tickets belong to the demo requesters, so that each of them has something to show:
 * Emil (logs in directly) can answer a question, confirm or reopen a solution and rate one;
 * Rita has a solution to confirm and a ticket in progress.
 */
const DEMO_REQUESTER_TICKETS: { requester: string; ending: Ending; unrated?: boolean }[] = [
  { requester: 'emil', ending: 'waiting' },
  { requester: 'emil', ending: 'resolved', unrated: true },
  { requester: 'emil', ending: 'closed-confirmed', unrated: true },
  { requester: 'emil', ending: 'new-queue' },
  { requester: 'emil', ending: 'in-progress' },
  { requester: 'emil', ending: 'closed-auto' },
  { requester: 'emil', ending: 'closed-confirmed' },
  { requester: 'rita', ending: 'resolved', unrated: true },
  { requester: 'rita', ending: 'in-progress' },
  { requester: 'rita', ending: 'closed-confirmed' },
  { requester: 'rita', ending: 'closed-auto' },
  { requester: 'rita', ending: 'closed-cancelled' },
];

type Plan = {
  ending: Ending;
  story: DemoStory;
  title: string;
  place: string;
  requester: Person;
  /** Who typed it in: usually the requester, sometimes Support after a phone call. */
  createdBy: Person;
  createdAt: number;
  /** A solved ticket the demo requester may still rate, left unrated for the demo. */
  unrated: boolean;
};

/**
 * How many of the open tickets are past an SLA deadline (overdue), per ending. The other
 * open tickets are made young enough to be within their deadlines when the script runs.
 */
const OVERDUE: Partial<Record<Ending, number>> = {
  'new-unassigned': 1,
  'in-progress': 2,
  waiting: 1,
};

/** Days back from now that a ticket with this ending was created. */
function ageInDays(
  ending: Ending,
  priority: TicketPriority,
  categoryName: string,
  overdue: boolean,
): number {
  const target = slaTimes(priority, categoryName);
  const responseDays = target.responseMinutes / (24 * 60);
  const resolutionDays = target.resolutionMinutes / (24 * 60);
  switch (ending) {
    case 'new-queue':
    case 'new-assigned':
    case 'new-unassigned':
      // Not answered yet: still within the response target, or (overdue) well past it.
      return overdue ? responseDays * between(2, 4) : responseDays * between(0.1, 0.8);
    case 'in-progress':
    case 'in-progress-reopened':
    case 'waiting':
      return overdue ? resolutionDays * between(1.2, 2) : resolutionDays * between(0.3, 0.85);
    case 'resolved':
      // Solved in the last days, after about the time its priority allows.
      return between(0.3, 4) + resolutionDays * between(0.2, 0.9);
    case 'closed-auto':
      // Resolved at least 7 days ago, so the system had time to close it.
      return between(16, 88);
    default:
      return between(2, 88);
  }
}

/** A weekday working hour (6:00-16:00 UTC) on that day, for the creation of closed tickets. */
function workingHour(moment: number): number {
  const date = new Date(moment);
  if (date.getUTCDay() === 0) date.setUTCDate(date.getUTCDate() - 2); // Sunday -> Friday
  if (date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() - 1); // Saturday -> Friday
  date.setUTCHours(6 + Math.floor(random() * 10), Math.floor(random() * 60), 0, 0);
  return Math.min(date.getTime(), NOW - HOUR);
}

function planTickets(people: Map<string, Person>): Plan[] {
  const requesters = [...people.values()].filter(
    (person) => person.role === 'REQUESTER' && person.key !== 'emil' && person.key !== 'rita',
  );
  const staff = [...people.values()].filter((person) => person.role !== 'REQUESTER');
  const fixed = [...DEMO_REQUESTER_TICKETS];
  const storyUses = new Map<string, number>();
  const overdueToGo = { ...OVERDUE };

  // A ticket that is still NEW and has no team must be in a category without one.
  const storiesFor = (ending: Ending) => {
    const teamless = (story: DemoStory) =>
      CATEGORIES.find((category) => category.name === story.category)!.team === null;
    if (ending === 'new-unassigned') return STORIES.filter(teamless);
    if (ending === 'new-queue') return STORIES.filter((story) => !teamless(story));
    return STORIES;
  };

  const plans: Plan[] = [];
  for (const [ending, count] of ENDINGS) {
    for (let i = 0; i < count; i++) {
      // The story used least so far (the first of those in a shuffled order), so every story
      // appears and none too often.
      const candidates = storiesFor(ending);
      const leastUsed = Math.min(...candidates.map((story) => storyUses.get(story.key) ?? 0));
      const story = pick(candidates.filter((s) => (storyUses.get(s.key) ?? 0) === leastUsed));
      const uses = storyUses.get(story.key) ?? 0;
      storyUses.set(story.key, uses + 1);

      const demoTicket = fixed.findIndex((entry) => entry.ending === ending);
      const requester =
        demoTicket >= 0 ? people.get(fixed[demoTicket]!.requester)! : pick(requesters);
      const unrated = demoTicket >= 0 && fixed[demoTicket]!.unrated === true;
      if (demoTicket >= 0) fixed.splice(demoTicket, 1);

      const overdueLeft = overdueToGo[ending] ?? 0;
      if (overdueLeft > 0) overdueToGo[ending] = overdueLeft - 1;
      const age = unrated
        ? between(2, 8)
        : ageInDays(ending, story.priority, story.category, overdueLeft > 0);
      // Closed tickets get a working hour; open ones keep their exact age (their deadlines).
      const createdAt = ending.startsWith('closed')
        ? workingHour(NOW - age * DAY)
        : NOW - age * DAY;
      const place = pick(PLACES);
      plans.push({
        ending,
        story,
        title: story.titles[uses % story.titles.length]!.replace('{place}', place),
        place,
        requester,
        // One ticket in eight was phoned in and typed by Support.
        createdBy: chance(0.12) ? pick(staff.filter((p) => p.role === 'SUPPORT')) : requester,
        createdAt: toMinute(createdAt),
        unrated,
      });
    }
  }
  // The ticket numbers follow the creation dates, as they would in real life.
  return plans.sort((a, b) => a.createdAt - b.createdAt);
}

// ---------------------------------------------------------------------------
// Playing a ticket's story: the same rows the tickets service writes for each step
// ---------------------------------------------------------------------------

/** Everything that will be saved, collected first and then written in a few big inserts. */
const rows = {
  tickets: [] as Prisma.TicketCreateManyInput[],
  comments: [] as Prisma.CommentCreateManyInput[],
  events: [] as Prisma.TicketEventCreateManyInput[],
  assignees: [] as Prisma.TicketAssigneeCreateManyInput[],
  ticketGroups: [] as Prisma.TicketGroupCreateManyInput[],
  outcomes: [] as Prisma.TicketOutcomeMemberCreateManyInput[],
  notifications: [] as Prisma.NotificationCreateManyInput[],
};
// The ids are given here, so a history entry can point at its comment before anything is
// saved. Afterwards PostgreSQL's own id counters are moved past them (moveIdCounters).
let nextCommentId = 1;
let nextEventId = 1;

type World = {
  people: Map<string, Person>;
  peopleById: Map<number, Person>;
  teams: Map<string, Team>;
  teamsById: Map<number, Team>;
  categories: Map<string, Category>;
  articles: Map<string, ArticleLink>;
};

/** One ticket while its story is played. */
type TicketState = {
  id: number;
  title: string;
  story: DemoStory;
  place: string;
  requester: Person;
  category: Category;
  priority: TicketPriority;
  status: TicketStatus;
  personIds: number[];
  groupIds: number[];
  createdAt: number;
  firstRespondedAt: number | null;
  resolvedAt: number | null;
  closedAt: number | null;
  closeReason: 'DUPLICATE' | 'INVALID' | 'CANCELLED' | null;
  rating: number | null;
  ratingComment: string | null;
  ratedAt: number | null;
  /** The last moment anything happened (the ticket's updatedAt). */
  lastActivity: number;
  /** Everyone who has written on the ticket (for @-mentions). */
  authorIds: Set<number>;
};

const isStaffPerson = (person: Person) => person.role !== 'REQUESTER';
const label = (ticket: TicketState) => `#${ticket.id} ${ticket.title}`;
const personRef = (person: Person) => ({ id: person.id, fullName: person.fullName });

/** The personal assignees and the members of the ticket's groups, like the notifications module. */
function assignedIds(ticket: TicketState, world: World): Set<number> {
  return new Set([
    ...ticket.personIds,
    ...ticket.groupIds.flatMap((groupId) => world.teamsById.get(groupId)!.memberIds),
  ]);
}

/**
 * Writes notifications like `deliver()` in notifications.events.ts: never to the person who
 * did it, and only to staff or the ticket's requester. Older ones have been read; of the
 * last two days' some are still unread, so the bell shows a number.
 */
function notify(
  ticket: TicketState,
  world: World,
  actorId: number | null,
  messages: Map<number, { type: NotificationType; text: string }>,
  at: number,
): void {
  for (const [userId, message] of messages) {
    const person = world.peopleById.get(userId)!;
    if (userId === actorId || (!isStaffPerson(person) && userId !== ticket.requester.id)) continue;
    const age = NOW - at;
    const read = age > 2 * DAY ? chance(0.95) : chance(0.4);
    const readAt = read
      ? toMinute(Math.min(at + between(5 * MINUTE, 20 * HOUR), NOW - MINUTE))
      : null;
    rows.notifications.push({
      userId,
      ticketId: ticket.id,
      actorId,
      type: message.type,
      message: message.text,
      readAt: readAt === null ? null : new Date(readAt),
      createdAt: new Date(at),
    });
  }
}

function addEvent(
  ticket: TicketState,
  actorId: number | null,
  type: Prisma.TicketEventCreateManyInput['type'],
  details: Prisma.InputJsonObject | undefined,
  at: number,
  commentId?: number,
): void {
  rows.events.push({
    id: nextEventId++,
    ticketId: ticket.id,
    actorId,
    type,
    details,
    commentId,
    createdAt: new Date(at),
  });
  ticket.lastActivity = Math.max(ticket.lastActivity, at);
}

/** Fills in {place}, {@team}, {@colleague} and {article:key} (see demo-data.ts). */
function fillIn(text: string, ticket: TicketState, world: World, authorId: number): string {
  const team = ticket.category.team ?? world.teams.get('desk')!;
  const groupMention = (t: Team) => `[@${t.name}](mention:group:${t.id})`;
  const colleagues = team.memberIds.filter((id) => id !== authorId);
  const colleague = world.peopleById.get(pick(colleagues))!;
  return text
    .replaceAll('{place}', ticket.place)
    .replaceAll('{@team}', groupMention(team))
    .replaceAll('{@desk}', groupMention(world.teams.get('desk')!))
    .replaceAll('{@net}', groupMention(world.teams.get('net')!))
    .replaceAll('{@apps}', groupMention(world.teams.get('apps')!))
    .replaceAll('{@colleague}', `[@${colleague.fullName}](mention:${colleague.id})`)
    .replace(/\{article:([\w-]+)\}/g, (_, key: string) => {
      const article = world.articles.get(key)!;
      return `[${article.title}](/help/${article.id})`;
    });
}

/**
 * Who an @-mention in a comment reaches, like `mentionedUserIds()` in
 * notifications.events.ts: a team's members, or a person taking part in the ticket; in an
 * internal note only staff.
 */
function mentionedIds(ticket: TicketState, world: World, body: string, internal: boolean) {
  const participants = new Set([
    ticket.requester.id,
    ...assignedIds(ticket, world),
    ...ticket.authorIds,
  ]);
  const ids = new Set<number>();
  for (const match of body.matchAll(/\(mention:group:(\d+)\)/g)) {
    for (const id of world.teamsById.get(Number(match[1]))!.memberIds) ids.add(id);
  }
  for (const match of body.matchAll(/\(mention:(\d+)\)/g)) {
    if (participants.has(Number(match[1]))) ids.add(Number(match[1]));
  }
  return [...ids].filter((id) => !internal || isStaffPerson(world.peopleById.get(id)!));
}

/** Saves a comment and notes the first response (recordFirstResponse in the tickets service). */
function writeComment(
  ticket: TicketState,
  author: Person,
  body: string,
  internal: boolean,
  at: number,
): number {
  const id = nextCommentId++;
  rows.comments.push({
    id,
    ticketId: ticket.id,
    authorId: author.id,
    body,
    isInternal: internal,
    createdAt: new Date(at),
  });
  ticket.authorIds.add(author.id);
  if (!internal && isStaffPerson(author) && ticket.firstRespondedAt === null) {
    ticket.firstRespondedAt = at;
  }
  ticket.lastActivity = Math.max(ticket.lastActivity, at);
  return id;
}

/** createTicket(): the ticket, its CREATED entry, its team, and "new ticket" notifications. */
function create(plan: Plan, id: number, world: World): TicketState {
  const category = world.categories.get(plan.story.category)!;
  const ticket: TicketState = {
    id,
    title: plan.title,
    story: plan.story,
    place: plan.place,
    requester: plan.requester,
    category,
    priority: plan.story.priority,
    status: 'NEW',
    personIds: [],
    groupIds: [],
    createdAt: plan.createdAt,
    firstRespondedAt: null,
    resolvedAt: null,
    closedAt: null,
    closeReason: null,
    rating: null,
    ratingComment: null,
    ratedAt: null,
    lastActivity: plan.createdAt,
    authorIds: new Set(),
  };
  addEvent(ticket, plan.createdBy.id, 'CREATED', undefined, plan.createdAt);
  // Routing (F-24): a category with a team puts the ticket into that team's queue.
  if (category.team) {
    ticket.groupIds.push(category.team.id);
    rows.ticketGroups.push({
      ticketId: id,
      groupId: category.team.id,
      assignedAt: new Date(plan.createdAt),
    });
    addEvent(
      ticket,
      null,
      'ASSIGNEES_CHANGED',
      {
        added: [],
        removed: [],
        addedGroups: [{ id: category.team.id, name: category.team.name }],
        removedGroups: [],
      },
      plan.createdAt,
    );
  }
  // Every Support user hears about a new ticket; the requester too if Support typed it in.
  const actor = plan.createdBy;
  const messages = new Map<number, { type: NotificationType; text: string }>();
  for (const person of world.people.values()) {
    if (person.role === 'SUPPORT' && person.id !== ticket.requester.id) {
      messages.set(person.id, {
        type: 'TICKET_CREATED',
        text: `${actor.fullName} created ${label(ticket)}`,
      });
    }
  }
  if (actor.id !== ticket.requester.id) {
    messages.set(ticket.requester.id, {
      type: 'TICKET_CREATED',
      text: `${actor.fullName} created ${label(ticket)} for you`,
    });
  }
  notify(ticket, world, actor.id, messages, plan.createdAt);
  return ticket;
}

/** setAssignees() adding people: an ASSIGNEES_CHANGED entry and "assigned you" notifications. */
function assign(ticket: TicketState, world: World, by: Person, people: Person[], at: number): void {
  at = toMinute(at);
  const added = people.filter((person) => !ticket.personIds.includes(person.id));
  if (added.length === 0) return;
  for (const person of added) {
    ticket.personIds.push(person.id);
    rows.assignees.push({ ticketId: ticket.id, userId: person.id, assignedAt: new Date(at) });
  }
  addEvent(
    ticket,
    by.id,
    'ASSIGNEES_CHANGED',
    { added: added.map(personRef), removed: [], addedGroups: [], removedGroups: [] },
    at,
  );
  const messages = new Map(
    added.map((person) => [
      person.id,
      { type: 'ASSIGNED' as const, text: `${by.fullName} assigned you to ${label(ticket)}` },
    ]),
  );
  notify(ticket, world, by.id, messages, at);
}

/** The sentence of a status change, like statusSentence() in notifications.events.ts. */
function statusSentence(
  actor: Person | null,
  ticket: TicketState,
  from: TicketStatus,
  to: TicketStatus,
  forRequester: boolean,
): string {
  if (actor === null) {
    return `${label(ticket)} was closed automatically, ${AUTO_CLOSE_AFTER_DAYS} days after it was resolved`;
  }
  const name = actor.fullName;
  switch (to) {
    case 'RESOLVED':
      return forRequester
        ? `${name} resolved ${label(ticket)}. Please confirm the solution or reopen the ticket`
        : `${name} resolved ${label(ticket)}`;
    case 'CLOSED':
      return `${name} closed ${label(ticket)}`;
    case 'WAITING_ON_REQUESTER':
      return forRequester
        ? `${name} needs your answer on ${label(ticket)}`
        : `${name} is waiting for the requester on ${label(ticket)}`;
    case 'IN_PROGRESS':
      if (from === 'RESOLVED') return `${name} reopened ${label(ticket)}`;
      if (from === 'NEW') return `${name} started working on ${label(ticket)}`;
      return `${name} continued working on ${label(ticket)}`;
    default:
      return `${name} changed the status of ${label(ticket)}`;
  }
}

/**
 * changeStatus(): the new status and its dates, the "who resolved / closed it" records, the
 * note that comes with it, the history entry and the notifications. `actor` null is the
 * system's automatic close.
 */
function changeStatus(
  ticket: TicketState,
  world: World,
  actor: Person | null,
  to: TicketStatus,
  at: number,
  options: { comment?: string; closeReason?: TicketState['closeReason'] } = {},
): void {
  at = toMinute(at);
  const from = ticket.status;
  ticket.status = to;
  if (to === 'RESOLVED') ticket.resolvedAt = at;
  if (from === 'RESOLVED' && to === 'IN_PROGRESS') ticket.resolvedAt = null;
  if (to === 'CLOSED') {
    ticket.closedAt = at;
    ticket.closeReason = options.closeReason ?? null;
  }
  // Who is on the ticket now gets the credit (a ticket resolved twice keeps its first record).
  if (to === 'RESOLVED' || to === 'CLOSED') {
    for (const userId of assignedIds(ticket, world)) {
      const known = rows.outcomes.some(
        (row) => row.ticketId === ticket.id && row.userId === userId && row.outcome === to,
      );
      if (!known)
        rows.outcomes.push({ ticketId: ticket.id, userId, outcome: to, recordedAt: new Date(at) });
    }
  }
  const commentId =
    options.comment && actor ? writeComment(ticket, actor, options.comment, false, at) : undefined;
  addEvent(
    ticket,
    actor?.id ?? null,
    'STATUS_CHANGED',
    { from, to, closeReason: options.closeReason ?? null },
    at,
    commentId,
  );
  // Starting a ticket nobody is assigned to makes the person starting it responsible.
  if (from === 'NEW' && to === 'IN_PROGRESS' && ticket.personIds.length === 0 && actor) {
    ticket.personIds.push(actor.id);
    rows.assignees.push({ ticketId: ticket.id, userId: actor.id, assignedAt: new Date(at) });
    addEvent(
      ticket,
      actor.id,
      'ASSIGNEES_CHANGED',
      { added: [personRef(actor)], removed: [], addedGroups: [], removedGroups: [] },
      at,
    );
  }

  const messages = new Map<number, { type: NotificationType; text: string }>();
  for (const userId of [...assignedIds(ticket, world), ticket.requester.id]) {
    const forRequester = userId === ticket.requester.id;
    messages.set(userId, {
      type: 'STATUS_CHANGED',
      text: statusSentence(actor, ticket, from, to, forRequester),
    });
  }
  notify(ticket, world, actor?.id ?? null, messages, at);
}

/**
 * addComment(): a reply or internal note, with its notifications (and @-mentions). The
 * requester's answer to a question puts the ticket back to In progress.
 */
function comment(
  ticket: TicketState,
  world: World,
  author: Person,
  text: string,
  internal: boolean,
  at: number,
) {
  at = toMinute(at);
  const body = fillIn(text, ticket, world, author.id);
  writeComment(ticket, author, body, internal, at);
  if (!internal && author.id === ticket.requester.id && ticket.status === 'WAITING_ON_REQUESTER') {
    ticket.status = 'IN_PROGRESS';
    addEvent(
      ticket,
      author.id,
      'STATUS_CHANGED',
      { from: 'WAITING_ON_REQUESTER', to: 'IN_PROGRESS', closeReason: null },
      at,
    );
  }
  const sentence = internal
    ? `${author.fullName} wrote an internal note on ${label(ticket)}`
    : `${author.fullName} replied on ${label(ticket)}`;
  const messages = new Map<number, { type: NotificationType; text: string }>();
  for (const userId of assignedIds(ticket, world)) {
    messages.set(userId, { type: 'COMMENT', text: sentence });
  }
  if (!internal) messages.set(ticket.requester.id, { type: 'COMMENT', text: sentence });
  const mention = internal
    ? `${author.fullName} mentioned you in an internal note on ${label(ticket)}`
    : `${author.fullName} mentioned you on ${label(ticket)}`;
  for (const userId of mentionedIds(ticket, world, body, internal)) {
    messages.set(userId, { type: 'MENTION', text: mention });
  }
  notify(ticket, world, author.id, messages, at);
}

/** rateTicket(): the stars, an optional comment, and the RATED history entry. */
function rate(ticket: TicketState, at: number, stars: number, text: string | null): void {
  at = toMinute(at);
  ticket.rating = stars;
  ticket.ratingComment = text;
  ticket.ratedAt = at;
  addEvent(ticket, ticket.requester.id, 'RATED', { rating: stars }, at);
}

/** updateTicket() changing the priority: new deadlines from the creation time. */
function changePriority(ticket: TicketState, by: Person, to: TicketPriority, at: number): void {
  at = toMinute(at);
  addEvent(ticket, by.id, 'PRIORITY_CHANGED', { from: ticket.priority, to }, at);
  ticket.priority = to;
}

// ---------------------------------------------------------------------------
// The stories
// ---------------------------------------------------------------------------

/** Who works on a ticket: someone from its team (Sam often, he is the demo's Support user). */
function pickWorker(ticket: TicketState, world: World): Person {
  const team = ticket.category.team ?? world.teams.get('desk')!;
  if (chance(0.06)) return world.people.get('ada')!;
  if (team.memberIds.includes(world.people.get('sam')!.id) && chance(0.4)) {
    return world.people.get('sam')!;
  }
  return world.peopleById.get(pick(team.memberIds))!;
}

/** How long solving a ticket takes: mostly within its SLA target. */
function solvingTime(ticket: TicketState): number {
  const target = slaTimes(ticket.priority, ticket.category.name).resolutionMinutes * MINUTE;
  return chance(0.82) ? target * between(0.15, 0.9) : target * between(1.1, 2.2);
}

/** How long until Support first answers: mostly within the response target. */
function responseTime(ticket: TicketState): number {
  const target = slaTimes(ticket.priority, ticket.category.name).responseMinutes * MINUTE;
  return chance(0.85) ? target * between(0.1, 0.8) : target * between(1.2, 2.5);
}

const NEXT_PRIORITY: Record<TicketPriority, TicketPriority> = {
  LOW: 'MEDIUM',
  MEDIUM: 'HIGH',
  HIGH: 'URGENT',
  URGENT: 'URGENT',
};

function play(plan: Plan, id: number, world: World, earlier: TicketState[]): TicketState {
  const ticket = create(plan, id, world);
  const { story, requester, ending } = plan;
  const worker = pickWorker(ticket, world);
  const t0 = plan.createdAt;

  if (ending === 'new-queue' || ending === 'new-unassigned') return ticket;
  if (ending === 'new-assigned') {
    const lead =
      world.people.get('sam')!.id === worker.id
        ? world.people.get('lena')!
        : world.people.get('sam')!;
    assign(ticket, world, lead, [worker], t0 + between(5, 40) * MINUTE);
    return ticket;
  }

  // Closed without a solution: a duplicate or a wrong request is closed right away.
  if (ending === 'closed-duplicate' || ending === 'closed-invalid') {
    const at = t0 + between(20 * MINUTE, 5 * HOUR);
    const original = earlier.find((other) => other.story.key === story.key);
    const text =
      ending === 'closed-duplicate'
        ? original
          ? `Thanks! This is the same problem as #${original.id}, which we are already working on, so I'm closing this one.`
          : 'This was already reported by a colleague, so I’m closing this one as a duplicate.'
        : pick(INVALID_TEXTS);
    changeStatus(ticket, world, worker, 'CLOSED', at, {
      comment: text,
      closeReason: ending === 'closed-duplicate' ? 'DUPLICATE' : 'INVALID',
    });
    return ticket;
  }

  // Everything else: Support starts and replies...
  const solved = ending.startsWith('closed') && ending !== 'closed-cancelled';
  const stillOpen =
    ending === 'in-progress' || ending === 'in-progress-reopened' || ending === 'waiting';
  let end: number; // when the work ends: resolved, or (still open) the last activity
  if (ending === 'resolved') {
    // Resolved less than 7 days ago, or the server's automatic close would close it.
    end = Math.min(Math.max(t0 + solvingTime(ticket), NOW - 6 * DAY), NOW - 2 * HOUR);
  } else if (stillOpen) {
    end = NOW - between(10 * MINUTE, Math.min(6 * HOUR, (NOW - t0) * 0.3));
  } else {
    end = t0 + solvingTime(ticket);
  }
  // A confirmed or cancelled ticket must have been closed by now, an automatic close 7 days
  // after the solution: squeeze the work into the time there is.
  const latestEnd =
    ending === 'closed-auto' ? NOW - (AUTO_CLOSE_AFTER_DAYS + 1) * DAY : NOW - 3 * HOUR;
  if (!stillOpen && ending !== 'resolved' && end > latestEnd) end = t0 + (latestEnd - t0) * 0.7;
  if (ending === 'resolved' && end <= t0) end = t0 + (NOW - t0) * 0.6;
  /** A moment `share` (0 to 1) of the way from the first answer to the end. */
  const start = Math.min(t0 + responseTime(ticket), t0 + (end - t0) * 0.25);
  const step = (share: number) => Math.round(start + (end - start) * share);

  if (ticket.groupIds.length > 0 && chance(0.4)) {
    // Taken from the queue first (takeTicket), then started.
    assign(ticket, world, worker, [worker], start - MINUTE);
  }
  changeStatus(ticket, world, worker, 'IN_PROGRESS', start);
  comment(ticket, world, worker, story.reply, false, start + 2 * MINUTE);
  // Some conversations have a little more back and forth.
  if (chance(0.5)) comment(ticket, world, requester, pick(REQUESTER_FOLLOW_UPS), false, step(0.15));
  if (chance(0.45)) comment(ticket, world, worker, pick(STAFF_FOLLOW_UPS), false, step(0.25));

  // (Only on finished tickets: a higher priority moves the deadlines of an open one.)
  if (!stillOpen && ending !== 'resolved' && chance(0.08) && ticket.priority !== 'URGENT') {
    changePriority(ticket, worker, NEXT_PRIORITY[ticket.priority], step(0.1));
  }
  if (story.note && chance(0.6)) {
    const team = ticket.category.team ?? world.teams.get('desk')!;
    const author = chance(0.6) ? worker : world.peopleById.get(pick(team.memberIds))!;
    comment(ticket, world, author, story.note, true, step(0.2));
  }
  if (chance(0.12)) {
    // A second pair of hands: another colleague is added.
    const helper = pick(
      [...world.people.values()].filter((p) => isStaffPerson(p) && p.id !== worker.id),
    );
    assign(ticket, world, worker, [helper], step(0.3));
  }

  if (ending === 'closed-cancelled') {
    comment(ticket, world, requester, pick(CANCEL_TEXTS), false, step(0.5));
    changeStatus(ticket, world, worker, 'CLOSED', step(0.6), {
      comment: 'Closing it then. Get in touch any time if it comes back.',
      closeReason: 'CANCELLED',
    });
    return ticket;
  }

  // ...asks a question (in about half of the cases), and gets an answer.
  if (ending === 'waiting' || chance(0.45)) {
    changeStatus(ticket, world, worker, 'WAITING_ON_REQUESTER', step(0.4), {
      comment: fillIn(story.question, ticket, world, worker.id),
    });
    if (ending === 'waiting') return ticket;
    comment(ticket, world, requester, story.answer, false, step(0.6));
  } else if (chance(0.5)) {
    comment(ticket, world, requester, story.answer, false, step(0.55));
  }
  if (ending === 'in-progress') return ticket;

  // The solution, possibly reopened once by the requester.
  const solution = fillIn(story.solution, ticket, world, worker.id);
  if (ending === 'closed-reopened' || ending === 'in-progress-reopened') {
    changeStatus(ticket, world, worker, 'RESOLVED', step(0.7), { comment: solution });
    changeStatus(ticket, world, requester, 'IN_PROGRESS', step(0.8), {
      comment: pick(REOPEN_TEXTS),
    });
    if (ending === 'in-progress-reopened') {
      comment(
        ticket,
        world,
        worker,
        'Sorry about that – I’m looking into it again today.',
        false,
        step(0.9),
      );
      return ticket;
    }
    comment(
      ticket,
      world,
      worker,
      'Thanks for telling us. We found a second cause and fixed it as well.',
      false,
      step(0.95),
    );
    changeStatus(ticket, world, worker, 'RESOLVED', end, {
      comment: 'Fixed the second cause too. Please let us know if it happens again.',
    });
  } else {
    changeStatus(ticket, world, worker, 'RESOLVED', end, { comment: solution });
  }
  if (ending === 'resolved') {
    // Most wait for the requester's answer; one was rated already.
    if (!plan.unrated && chance(0.2)) {
      rate(ticket, Math.min(end + between(10, 120) * MINUTE, NOW - MINUTE), 5, null);
    }
    return ticket;
  }

  // Closing: confirmed by the requester, or by the system after 7 days.
  let closedAt: number;
  if (ending === 'closed-auto') {
    closedAt = end + AUTO_CLOSE_AFTER_DAYS * DAY + between(1, 59) * MINUTE;
    changeStatus(ticket, world, null, 'CLOSED', closedAt);
  } else {
    closedAt = Math.min(end + between(15 * MINUTE, 2 * DAY), NOW - 2 * HOUR);
    const thanks = pick(THANKS);
    changeStatus(ticket, world, requester, 'CLOSED', closedAt, thanks ? { comment: thanks } : {});
  }
  // Most solved tickets get a rating, given soon after the solution.
  if (solved && !plan.unrated && chance(0.75)) {
    const stars = pick([5, 5, 5, 5, 4, 4, 4, 3, 2]);
    const ratedAt = Math.min(end + between(10 * MINUTE, 1.5 * DAY), NOW - MINUTE);
    rate(ticket, ratedAt, stars, chance(0.35) ? pick(RATING_COMMENTS) : null);
  }
  return ticket;
}

/** The ticket row itself, after its story: status, dates, SLA deadlines, rating. */
function ticketRow(ticket: TicketState, plan: Plan): Prisma.TicketCreateManyInput {
  const due = dueDates(new Date(ticket.createdAt), slaTimes(ticket.priority, ticket.category.name));
  const date = (moment: number | null) => (moment === null ? null : new Date(moment));
  return {
    id: ticket.id,
    title: ticket.title,
    description: plan.story.description.replaceAll('{place}', plan.place),
    status: ticket.status,
    priority: ticket.priority,
    closeReason: ticket.closeReason,
    categoryId: ticket.category.id,
    requesterId: ticket.requester.id,
    createdById: plan.createdBy.id,
    createdAt: new Date(ticket.createdAt),
    updatedAt: new Date(ticket.lastActivity),
    resolvedAt: date(ticket.resolvedAt),
    closedAt: date(ticket.closedAt),
    ...due,
    firstRespondedAt: date(ticket.firstRespondedAt),
    rating: ticket.rating,
    ratingComment: ticket.ratingComment,
    ratedAt: date(ticket.ratedAt),
  };
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

/**
 * The ticket page shows the history and the conversation in id order, so the ids must
 * follow the time. The steps above are mostly written in time order, but not always (a
 * rating can come before the automatic close, a squeezed timeline can swap two steps), so
 * both lists are sorted by time and numbered again here; the history entries' links to
 * their comments are renumbered with them.
 */
function numberInTimeOrder(): void {
  const time = (row: { createdAt?: Date | string }) => new Date(row.createdAt!).getTime();
  rows.comments.sort((a, b) => time(a) - time(b) || a.id! - b.id!);
  const newCommentId = new Map<number, number>();
  rows.comments.forEach((row, index) => {
    newCommentId.set(row.id!, index + 1);
    row.id = index + 1;
  });
  rows.events.sort((a, b) => time(a) - time(b) || a.id! - b.id!);
  rows.events.forEach((row, index) => {
    row.id = index + 1;
    if (row.commentId) row.commentId = newCommentId.get(row.commentId)!;
  });
}

/** After rows with our own ids, PostgreSQL's id counters must continue after them. */
async function moveIdCounters(): Promise<void> {
  for (const table of [
    'User',
    'Group',
    'Category',
    'Article',
    'Ticket',
    'Comment',
    'TicketEvent',
  ]) {
    await prisma.$executeRawUnsafe(
      `SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), (SELECT MAX("id") FROM "${table}"))`,
    );
  }
}

async function main() {
  // --if-empty: the Docker demo runs this every time it starts. The first start (an empty
  // database) loads the demo; every later start keeps what is there, without an error.
  if (process.argv.includes('--if-empty')) {
    const { tickets, otherUsers } = await countExisting();
    if (tickets > 0 || otherUsers > 0) {
      console.log('The database already has data: the demo data is not loaded again.');
      // Accounts but no tickets: most likely an earlier load stopped halfway.
      if (tickets === 0) {
        console.warn(
          'It has accounts but no tickets. If the demo data is incomplete, load it again:',
        );
        console.warn('  npm run db:seed:demo -- --reset');
      }
      return;
    }
  }

  const reset = process.argv.includes('--reset');
  if (!(await checkSafeToRun(reset))) {
    process.exitCode = 1;
    return;
  }
  await deleteEverything();

  const people = await createPeople();
  const teams = await createTeams(people);
  const categories = await createCategories(teams);
  await resetSlaTargets(categories);
  const articles = await createArticles(people, categories);
  const world: World = {
    people,
    peopleById: new Map([...people.values()].map((person) => [person.id, person])),
    teams,
    teamsById: new Map([...teams.values()].map((team) => [team.id, team])),
    categories,
    articles,
  };

  const plans = planTickets(people);
  const played: TicketState[] = [];
  plans.forEach((plan, index) => {
    const ticket = play(plan, index + 1, world, played);
    played.push(ticket);
    rows.tickets.push(ticketRow(ticket, plan));
  });

  numberInTimeOrder();
  // Parents before children: tickets, then what points at them.
  await prisma.ticket.createMany({ data: rows.tickets });
  await prisma.comment.createMany({ data: rows.comments });
  await prisma.ticketEvent.createMany({ data: rows.events });
  await prisma.ticketAssignee.createMany({ data: rows.assignees });
  await prisma.ticketGroup.createMany({ data: rows.ticketGroups });
  await prisma.ticketOutcomeMember.createMany({ data: rows.outcomes });
  await prisma.notification.createMany({ data: rows.notifications });
  await moveIdCounters();

  // A short summary, so whoever runs it sees what the demo contains.
  const byStatus = new Map<string, number>();
  for (const ticket of played) byStatus.set(ticket.status, (byStatus.get(ticket.status) ?? 0) + 1);
  const overdue = rows.tickets.filter((row) => {
    const sla = slaState(
      {
        status: row.status as TicketStatus,
        responseDueAt: row.responseDueAt as Date,
        resolutionDueAt: row.resolutionDueAt as Date,
        firstRespondedAt: (row.firstRespondedAt as Date | null) ?? null,
      },
      new Date(NOW),
    );
    return sla.responseOverdue || sla.resolutionOverdue;
  }).length;
  console.log(`${COMPANY}: demo data loaded.`);
  console.log(
    `  ${people.size} people, ${teams.size} teams, ${categories.size} categories, ${articles.size} articles`,
  );
  console.log(
    `  ${played.length} tickets: ${[...byStatus].map(([status, count]) => `${count} ${status}`).join(', ')}; ${overdue} overdue`,
  );
  console.log(
    `  ${rows.comments.length} comments, ${rows.events.length} history entries, ${rows.notifications.length} notifications`,
  );
  console.log(`Log in with the accounts in the README (password ${DEMO_PASSWORD}).`);
}

main()
  .catch((err: unknown) => {
    console.error('loading the demo data failed:', err);
    console.error('To start again from scratch: npm run db:seed:demo -- --reset');
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
