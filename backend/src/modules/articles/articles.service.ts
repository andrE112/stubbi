// The knowledge base (F-19, docs/vision-and-features.md "Knowledge base"): who may read,
// write and delete which article, and the article search.
//
//   - Requesters read published articles that are not internal. Anything else answers
//     404, as if it didn't exist (like a ticket they may not see).
//   - Support and Admin read everything, drafts and internal articles too, and write.
//   - Only an admin deletes.
import { summarize } from '@stubbi/shared';
import type {
  Article,
  ArticleListItem,
  ArticleListQuery,
  CreateArticleRequest,
  Page,
  UpdateArticleRequest,
} from '@stubbi/shared';
import { Prisma } from '../../generated/prisma/client.ts';
import { prisma } from '../../db.ts';
import { recordAudit } from '../../lib/audit.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.ts';
import { toPrefixQuery } from '../../lib/fulltext.ts';
import { isStaff } from '../tickets/ticket-status.ts';
import type { Actor } from '../tickets/ticket-status.ts';

const personFields = { select: { id: true, fullName: true } } as const;

const articleInclude = {
  category: { select: { id: true, name: true } },
  createdBy: personFields,
  updatedBy: personFields,
} satisfies Prisma.ArticleInclude;

type ArticleRow = Prisma.ArticleGetPayload<{ include: typeof articleInclude }>;

/** Which articles this person may read at all, as a database condition. */
function readableBy(actor: Actor): Prisma.ArticleWhereInput {
  return isStaff(actor.role) ? {} : { isPublished: true, isInternal: false };
}

function toListItem(article: ArticleRow): ArticleListItem {
  return {
    id: article.id,
    title: article.title,
    category: article.category,
    isPublished: article.isPublished,
    isInternal: article.isInternal,
    summary: summarize(article.body),
    updatedAt: article.updatedAt.toISOString(),
  };
}

function toArticle(article: ArticleRow, actor: Actor): Article {
  return {
    ...toListItem(article),
    body: article.body,
    createdBy: article.createdBy,
    updatedBy: article.updatedBy,
    createdAt: article.createdAt.toISOString(),
    actions: { canEdit: isStaff(actor.role), canDelete: actor.role === 'ADMIN' },
  };
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

/**
 * One page of the articles this person may read. With `q`, only those containing all
 * the words (also as the start of a longer word), the best match first; otherwise by
 * category and title, as the Help page groups them.
 */
export async function listArticles(
  actor: Actor,
  query: ArticleListQuery,
): Promise<Page<ArticleListItem>> {
  const { page, pageSize, q, categoryId, preferCategoryId, publishedOnly, publicOnly, anyWord } =
    query;

  const where: Prisma.ArticleWhereInput = {
    AND: [
      readableBy(actor),
      { categoryId },
      publishedOnly ? { isPublished: true } : {},
      publicOnly ? { isInternal: false } : {},
    ],
  };

  if (!q) {
    const [total, rows] = await Promise.all([
      prisma.article.count({ where }),
      prisma.article.findMany({
        where,
        include: articleInclude,
        orderBy: [{ category: { name: 'asc' } }, { title: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items: rows.map(toListItem), page, pageSize, total };
  }

  // A search: the matching ids with their rank, then only those this person may see.
  const ranks = await searchArticles(q, anyWord ? '|' : '&');
  const matching = await prisma.article.findMany({
    where: { AND: [where, { id: { in: [...ranks.keys()] } }] },
    select: { id: true, categoryId: true },
  });
  const preferred = (row: { categoryId: number }) =>
    preferCategoryId !== undefined && row.categoryId === preferCategoryId ? 1 : 0;
  // The preferred category first among matches, then the best match, then the newest.
  matching.sort(
    (a, b) =>
      preferred(b) - preferred(a) || (ranks.get(b.id) ?? 0) - (ranks.get(a.id) ?? 0) || b.id - a.id,
  );

  const pageIds = matching.slice((page - 1) * pageSize, page * pageSize).map((row) => row.id);
  const rows = await prisma.article.findMany({
    where: { id: { in: pageIds } },
    include: articleInclude,
  });
  rows.sort((a, b) => pageIds.indexOf(a.id) - pageIds.indexOf(b.id));
  return { items: rows.map(toListItem), page, pageSize, total: matching.length };
}

/**
 * The articles whose title or text contain all the words of `text` (`join` '&'), or any
 * of them ('|'), with how well each matches: more of the words, and words in the title,
 * rank higher. The expression is the one of the migration's index. `$queryRaw` sends
 * `${query}` as a parameter, never as part of the SQL.
 */
async function searchArticles(text: string, join: '&' | '|'): Promise<Map<number, number>> {
  const query = toPrefixQuery(text, join);
  if (query === null) return new Map();
  const rows = await prisma.$queryRaw<{ id: number; rank: number }[]>(Prisma.sql`
    SELECT a."id" AS id,
           (ts_rank(to_tsvector('english', a."title" || ' ' || a."body"), q)
             + ts_rank(to_tsvector('english', a."title"), q))::float8 AS rank
    FROM "Article" a, to_tsquery('english', ${query}) q
    WHERE to_tsvector('english', a."title" || ' ' || a."body") @@ q
  `);
  return new Map(rows.map((row) => [row.id, row.rank]));
}

export async function getArticle(actor: Actor, id: number): Promise<Article> {
  const article = await prisma.article.findFirst({
    where: { AND: [{ id }, readableBy(actor)] },
    include: articleInclude,
  });
  if (!article) throw new NotFoundError('Article not found.');
  return toArticle(article, actor);
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

/** A new article goes into an existing, active category; an existing one may keep its own. */
async function checkCategory(categoryId: number, currentId?: number): Promise<void> {
  if (categoryId === currentId) return;
  const category = await prisma.category.findUnique({ where: { id: categoryId } });
  if (!category || !category.isActive) {
    throw new ValidationError('The request contains invalid fields.', [
      { path: 'categoryId', message: 'Choose an existing, active category.' },
    ]);
  }
}

export async function createArticle(actor: Actor, input: CreateArticleRequest): Promise<Article> {
  if (!isStaff(actor.role)) throw new ForbiddenError('Only Support and Admin write articles.');
  await checkCategory(input.categoryId);

  const article = await prisma.article.create({
    data: { ...input, createdById: actor.userId, updatedById: actor.userId },
    include: articleInclude,
  });
  return toArticle(article, actor);
}

export async function updateArticle(
  actor: Actor,
  id: number,
  input: UpdateArticleRequest,
): Promise<Article> {
  if (!isStaff(actor.role)) throw new ForbiddenError('Only Support and Admin edit articles.');
  const current = await prisma.article.findUnique({ where: { id } });
  if (!current) throw new NotFoundError('Article not found.');
  if (input.categoryId !== undefined) await checkCategory(input.categoryId, current.categoryId);

  const article = await prisma.article.update({
    where: { id },
    data: { ...input, updatedById: actor.userId },
    include: articleInclude,
  });
  return toArticle(article, actor);
}

/** Deletes an article for good (admins), and notes it in the audit log with its title. */
export async function deleteArticle(actor: Actor, id: number): Promise<void> {
  if (actor.role !== 'ADMIN') throw new ForbiddenError('Only an admin can delete an article.');
  const article = await prisma.article.findUnique({ where: { id } });
  if (!article) throw new NotFoundError('Article not found.');

  await prisma.article.delete({ where: { id } });
  await recordAudit({
    actorId: actor.userId,
    action: 'ARTICLE_DELETED',
    entityType: 'Article',
    entityId: id,
    details: { title: article.title },
  });
}
