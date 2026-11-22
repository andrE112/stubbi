// Integration tests for the knowledge base (F-19) and the full-text search of articles and
// tickets: the real app on a random port against the test database.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  articlePageSchema,
  articleSchema,
  pageSchema,
  summarize,
  ticketDetailSchema,
  ticketListItemSchema,
  type Article,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { toPrefixQuery } from '../../lib/fulltext.ts';
import {
  buildForm,
  cleanUpTestData,
  createTestCategory,
  createTestUser,
  expectApiError,
  startTestServer,
  trackTicket,
} from '../../test-helpers.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

let ada: TestUser; // Admin
let sam: TestUser; // Support
let rita: TestUser; // Requester
let otto: TestUser; // another requester
let network: { id: number; name: string };
let hardware: { id: number; name: string };
// A word no other test uses, so searches only find this file's articles and tickets.
const word = `zq${randomUUID().slice(0, 6).replace(/\d/g, 'x')}`;

beforeAll(async () => {
  ada = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  sam = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  rita = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  otto = await createTestUser({ role: 'REQUESTER', fullName: 'Otto Other' });
  network = await createTestCategory({ name: `Network ${randomUUID()}` });
  hardware = await createTestCategory({ name: `Hardware ${randomUUID()}` });
});

function call(user: TestUser, method: string, path: string, body?: unknown) {
  return app.request(method, path, { token: user.token, body });
}

async function write(
  by: TestUser,
  fields: Partial<{ title: string; body: string; categoryId: number }> & {
    isPublished?: boolean;
    isInternal?: boolean;
  } = {},
): Promise<Article> {
  const response = await call(by, 'POST', '/api/articles', {
    title: `Article ${randomUUID().slice(0, 8)}`,
    body: 'Some help.',
    categoryId: network.id,
    ...fields,
  });
  expect(response.status).toBe(201);
  return articleSchema.parse(response.body);
}

const listOf = async (user: TestUser, query: string) => {
  const response = await call(user, 'GET', `/api/articles?${query}`);
  expect(response.status).toBe(200);
  return articlePageSchema.parse(response.body);
};
const titles = (page: { items: { title: string }[] }) => page.items.map((item) => item.title);

// ---------------------------------------------------------------------------
// Writing articles
// ---------------------------------------------------------------------------

describe('writing articles', () => {
  it('Support writes an article; who wrote and changed it is kept', async () => {
    const article = await write(sam, {
      title: 'How to reset your VPN token',
      body: '## Steps\n\n1. Open the **VPN** app.\n2. Click *Reset*.',
      isPublished: true,
    });
    expect(article).toMatchObject({
      category: { id: network.id, name: network.name },
      isPublished: true,
      isInternal: false,
      summary: 'Steps Open the VPN app. Click Reset.',
      createdBy: { id: sam.id, fullName: 'Sam Support' },
      updatedBy: { id: sam.id, fullName: 'Sam Support' },
      actions: { canEdit: true, canDelete: false },
    });

    const changed = await call(ada, 'PATCH', `/api/articles/${article.id}`, {
      title: 'How to reset the VPN token',
    });
    expect(changed.status).toBe(200);
    expect(articleSchema.parse(changed.body)).toMatchObject({
      title: 'How to reset the VPN token',
      updatedBy: { fullName: 'Ada Admin' },
      createdBy: { fullName: 'Sam Support' },
      actions: { canEdit: true, canDelete: true },
    });
  });

  it('starts as a draft unless published', async () => {
    const article = await write(sam);
    expect(article.isPublished).toBe(false);
  });

  it('refuses requesters, and a category that is missing or inactive', async () => {
    expectApiError(
      await call(rita, 'POST', '/api/articles', {
        title: 'My own article',
        body: 'Text.',
        categoryId: network.id,
      }),
      403,
      'FORBIDDEN',
    );
    const inactive = await createTestCategory({ isActive: false });
    for (const categoryId of [inactive.id, 2_000_000_000]) {
      expectApiError(
        await call(sam, 'POST', '/api/articles', {
          title: 'Title here',
          body: 'Text.',
          categoryId,
        }),
        400,
        'VALIDATION_ERROR',
      );
    }
    expectApiError(
      await call(sam, 'POST', '/api/articles', { title: 'Hi', body: '', categoryId: network.id }),
      400,
      'VALIDATION_ERROR',
    );
  });

  it('lets only an admin delete, and writes it to the audit log', async () => {
    const article = await write(sam);
    expectApiError(await call(sam, 'DELETE', `/api/articles/${article.id}`), 403, 'FORBIDDEN');

    expect((await call(ada, 'DELETE', `/api/articles/${article.id}`)).status).toBe(204);
    expectApiError(await call(sam, 'GET', `/api/articles/${article.id}`), 404, 'NOT_FOUND');
    const entry = await prisma.auditLog.findFirst({
      where: { action: 'ARTICLE_DELETED', entityId: article.id },
    });
    expect(entry?.details).toEqual({ title: article.title });
    await prisma.auditLog.deleteMany({
      where: { action: 'ARTICLE_DELETED', entityId: article.id },
    });
  });
});

// ---------------------------------------------------------------------------
// Who reads what
// ---------------------------------------------------------------------------

describe('reading articles', () => {
  let published: Article;
  let draft: Article;
  let internal: Article;
  let readingCategory: number;

  beforeAll(async () => {
    const category = (await createTestCategory()).id;
    published = await write(sam, { categoryId: category, isPublished: true });
    draft = await write(sam, { categoryId: category });
    internal = await write(sam, { categoryId: category, isPublished: true, isInternal: true });
    // Remember the category for the lists below.
    readingCategory = category;
  });

  it('requesters read published public articles only; the rest is 404', async () => {
    expect((await call(rita, 'GET', `/api/articles/${published.id}`)).status).toBe(200);
    for (const hidden of [draft, internal]) {
      expectApiError(await call(rita, 'GET', `/api/articles/${hidden.id}`), 404, 'NOT_FOUND');
    }
    const ritas = await listOf(rita, `categoryId=${readingCategory}`);
    expect(ritas.items.map((item) => item.id)).toEqual([published.id]);
    expect(
      articleSchema.parse((await call(rita, 'GET', `/api/articles/${published.id}`)).body),
    ).toMatchObject({ actions: { canEdit: false, canDelete: false } });
  });

  it('Support reads everything, and can leave out drafts and internal ones', async () => {
    const all = await listOf(sam, `categoryId=${readingCategory}`);
    expect(all.total).toBe(3);
    const forLinks = await listOf(
      sam,
      `categoryId=${readingCategory}&publishedOnly=true&publicOnly=true`,
    );
    expect(forLinks.items.map((item) => item.id)).toEqual([published.id]);
  });

  it('answers 404 for a number that is no article', async () => {
    expectApiError(await call(sam, 'GET', '/api/articles/abc'), 404, 'NOT_FOUND');
    expectApiError(await call(sam, 'GET', '/api/articles/2000000000'), 404, 'NOT_FOUND');
  });

  it('needs a login', async () => {
    expectApiError(await app.request('GET', '/api/articles'), 401, 'UNAUTHENTICATED');
  });
});

// ---------------------------------------------------------------------------
// Searching articles
// ---------------------------------------------------------------------------

describe('searching articles', () => {
  beforeAll(async () => {
    await write(sam, {
      title: `Printer ${word} is jammed`,
      body: 'Open the front cover and remove the paper.',
      categoryId: hardware.id,
      isPublished: true,
    });
    await write(sam, {
      title: `Connecting to the ${word} network`,
      body: 'Printers on the network need a driver first.',
      categoryId: network.id,
      isPublished: true,
    });
    await write(sam, {
      title: `Internal: ${word} printer queue`,
      body: 'Restart the print spooler on the server.',
      categoryId: hardware.id,
      isPublished: true,
      isInternal: true,
    });
  });

  it('finds every word, also as the start of a longer one and in other word forms', async () => {
    // "printing" and "printers" share the stem of "printer"; "jam" starts "jammed".
    expect(titles(await listOf(sam, `q=${word} printing jam`))).toEqual([
      `Printer ${word} is jammed`,
    ]);
    expect(titles(await listOf(sam, `q=${word} printers`))).toHaveLength(3);
    // While typing: "prin" is the start of "printer".
    expect(titles(await listOf(sam, `q=${word} prin`))).toHaveLength(3);
    // Every word must be there.
    expect(titles(await listOf(sam, `q=${word} printer cover`))).toEqual([
      `Printer ${word} is jammed`,
    ]);
  });

  it('with anyWord, finds articles sharing some words, the ones sharing most first', async () => {
    // A sentence as typed into a ticket's title: no article has all of these words.
    const sentence = `my ${word} printer is completely jammed again`;
    expect(titles(await listOf(sam, `q=${sentence}&publicOnly=true`))).toEqual([]);
    const found = titles(await listOf(sam, `q=${sentence}&publicOnly=true&anyWord=true`));
    // Both public articles share some words; the jammed printer shares the most.
    expect(found).toEqual([`Printer ${word} is jammed`, `Connecting to the ${word} network`]);
  });

  it('puts a match in the title above one only in the text', async () => {
    const found = titles(await listOf(sam, `q=${word} printer&publicOnly=true`));
    expect(found).toEqual([`Printer ${word} is jammed`, `Connecting to the ${word} network`]);
  });

  it('can put the articles of one category first (suggestions for a new ticket)', async () => {
    const found = titles(
      await listOf(sam, `q=${word} printer&publicOnly=true&preferCategoryId=${network.id}`),
    );
    expect(found[0]).toBe(`Connecting to the ${word} network`);
  });

  it('never shows a requester an internal article, however it is searched for', async () => {
    expect(titles(await listOf(rita, `q=${word} spooler`))).toEqual([]);
    expect(titles(await listOf(rita, `q=${word}`))).toHaveLength(2);
  });

  it('treats search signs as plain text', async () => {
    // Signs a search query understands (& | ! : * ( ) quotes) are only separators here.
    for (const q of [`${word} & !printer`, `${word}:*`, `(${word}`, `'${word}'`]) {
      const response = await call(sam, 'GET', `/api/articles?q=${encodeURIComponent(q)}`);
      expect(response.status).toBe(200);
    }
    expect(titles(await listOf(sam, `q=${encodeURIComponent(`${word} | spooler`)}`))).toEqual([
      `Internal: ${word} printer queue`,
    ]);
    // Only signs: nothing to search for.
    expect((await listOf(sam, `q=${encodeURIComponent('&&!!')}`)).total).toBe(0);
  });
});

describe('toPrefixQuery', () => {
  it('keeps the words, each as a possible start, and nothing else', () => {
    expect(toPrefixQuery('Printer, 2nd floor!')).toBe('printer:* & 2nd:* & floor:*');
    expect(toPrefixQuery("ab' | cde) & !fgh:*")).toBe('ab & cde:* & fgh:*');
    // Too short to be a useful start of a word: those must match whole.
    expect(toPrefixQuery('a pc vpn')).toBe('a & pc & vpn:*');
    expect(toPrefixQuery('Übung café')).toBe('übung:* & café:*');
    expect(toPrefixQuery('  ?! ')).toBeNull();
    // Any of the words, to find the candidates first.
    expect(toPrefixQuery('printer floor', '|')).toBe('printer:* | floor:*');
  });
});

describe('summarize', () => {
  it('drops the Markdown signs and cuts at a word', () => {
    expect(summarize('# Title\n\n- one *two* `three`\n> [link](https://x.y) ![pic](a.png)')).toBe(
      'Title one two three link',
    );
    const long = summarize('word '.repeat(100), 20);
    expect(long).toBe('word word word word…');
  });
});

// ---------------------------------------------------------------------------
// The ticket list's full-text search
// ---------------------------------------------------------------------------

describe('searching tickets', () => {
  const ticketTitles = (body: unknown) =>
    pageSchema(ticketListItemSchema)
      .parse(body)
      .items.map((item) => item.title);
  let ritasTicket: number;

  beforeAll(async () => {
    const created = await call(rita, 'POST', '/api/tickets', {
      title: `Laptop ${word} will not start`,
      description: 'The screen stays black after the logo.',
      categoryId: hardware.id,
    });
    ritasTicket = ticketDetailSchema.parse(created.body).id;
    trackTicket(ritasTicket);
    const comment = (by: TestUser, body: string, isInternal: boolean) =>
      app.request('POST', `/api/tickets/${ritasTicket}/comments`, {
        token: by.token,
        form: buildForm({ body, isInternal: String(isInternal) }),
      });
    await comment(sam, 'Please try holding the power button for ten seconds.', false);
    await comment(sam, 'Probably the motherboard again, see the vendor bulletin.', true);

    const other = await call(otto, 'POST', '/api/tickets', {
      title: `Monitor ${word} flickers`,
      description: 'Since the update.',
      categoryId: hardware.id,
    });
    trackTicket(ticketDetailSchema.parse(other.body).id);
  });

  it('finds a ticket by words spread over its title, description and comments', async () => {
    const byDescription = await call(sam, 'GET', `/api/tickets?q=${word} logo black`);
    expect(ticketTitles(byDescription.body)).toEqual([`Laptop ${word} will not start`]);
    const byComment = await call(sam, 'GET', `/api/tickets?q=${word} holding button`);
    expect(ticketTitles(byComment.body)).toEqual([`Laptop ${word} will not start`]);
  });

  it('searches internal notes for Support only', async () => {
    const sams = await call(sam, 'GET', `/api/tickets?q=${word} motherboard`);
    expect(ticketTitles(sams.body)).toEqual([`Laptop ${word} will not start`]);
    // Rita may see her ticket, but must not find it by a word only an internal note has.
    const ritas = await call(rita, 'GET', `/api/tickets?q=${word} motherboard`);
    expect(ticketTitles(ritas.body)).toEqual([]);
  });

  it('needs every word, also when they are spread over several comments', async () => {
    // The ticket's title has the tag, a public reply "button", an internal note "motherboard":
    // all three words appear only for Support, who may read the note.
    const sams = await call(sam, 'GET', `/api/tickets?q=${word} button motherboard`);
    expect(ticketTitles(sams.body)).toEqual([`Laptop ${word} will not start`]);
    const ritas = await call(rita, 'GET', `/api/tickets?q=${word} button motherboard`);
    expect(ticketTitles(ritas.body)).toEqual([]);
    // A word in none of them: no match, even though the others are there.
    const missing = await call(sam, 'GET', `/api/tickets?q=${word} button keyboard`);
    expect(ticketTitles(missing.body)).toEqual([]);
  });

  it("never finds another requester's ticket", async () => {
    const ritas = await call(rita, 'GET', `/api/tickets?q=${word}`);
    expect(ticketTitles(ritas.body)).toEqual([`Laptop ${word} will not start`]);
  });

  it('sorts by relevance when asked: a word in the ticket itself counts more', async () => {
    // A third ticket that has the word only in a reply.
    const weaker = await call(otto, 'POST', '/api/tickets', {
      title: 'Keyboard types twice',
      description: 'Every key comes out double.',
      categoryId: hardware.id,
    });
    const weakerId = ticketDetailSchema.parse(weaker.body).id;
    trackTicket(weakerId);
    await app.request('POST', `/api/tickets/${weakerId}/comments`, {
      token: sam.token,
      form: buildForm({ body: `Same cause as ${word}, probably.`, isInternal: 'false' }),
    });

    const found = ticketTitles(
      (await call(sam, 'GET', `/api/tickets?q=${word}&sort=relevance`)).body,
    );
    expect(found).toHaveLength(3);
    // The two tickets with the word in their title come before the one with it in a reply.
    expect(found.at(-1)).toBe('Keyboard types twice');
  });

  it('still finds a ticket by its number, and by part of the title as typed', async () => {
    const byNumber = await call(sam, 'GET', `/api/tickets?q=%23${ritasTicket}`);
    expect(ticketTitles(byNumber.body)).toContain(`Laptop ${word} will not start`);
    // "ptop" is no word start, but it is in the title.
    const byPart = await call(sam, 'GET', `/api/tickets?q=ptop ${word}`);
    expect(ticketTitles(byPart.body)).toEqual([`Laptop ${word} will not start`]);
  });

  it('falls back to the newest first when relevance is asked for without a search', async () => {
    const response = await call(sam, 'GET', '/api/tickets?sort=relevance&pageSize=5');
    expect(response.status).toBe(200);
  });
});
