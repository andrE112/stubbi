import { z } from 'zod';
import { idQuerySchema, idSchema } from './ids.ts';
import { pageSchema, paginationQuerySchema } from './pagination.ts';
import { personSchema } from './tickets.ts';

// The knowledge base (F-19, docs/vision-and-features.md "Knowledge base"): help articles
// written by Support and Admin in Markdown, each in one of the ticket categories.
//   - A draft (not published) is only visible to Support and Admin.
//   - An internal article is only for Support and Admin, like an internal note.
//   - Requesters read the published articles that are not internal.
//
//   GET    /api/articles          the articles this person may read; ?q= searches them
//   GET    /api/articles/:id      one article
//   POST   /api/articles          a new one (Support, Admin)
//   PATCH  /api/articles/:id      changes (Support, Admin)
//   DELETE /api/articles/:id      (Admin)

/** The longest search text the article and ticket searches accept. */
export const SEARCH_MAX_LENGTH = 100;

export const articleTitleSchema = z
  .string()
  .trim()
  .min(5, 'The title must be at least 5 characters long.')
  .max(150, 'The title may be at most 150 characters long.')
  // One line: control characters (line breaks, the NUL byte) don't belong in a title.
  .refine((title) => !/\p{Cc}/u.test(title), 'The title contains characters that are not allowed.');

export const articleBodySchema = z
  .string()
  .trim()
  .min(1, 'Write the article.')
  .max(50_000, 'The article may be at most 50,000 characters long.')
  .refine((text) => !text.includes('\0'), 'The article contains characters that are not allowed.');

export const createArticleRequestSchema = z.object({
  title: articleTitleSchema,
  body: articleBodySchema,
  categoryId: idSchema,
  isPublished: z.boolean().default(false),
  isInternal: z.boolean().default(false),
});
export type CreateArticleRequest = z.infer<typeof createArticleRequestSchema>;

/** Only the fields that change; at least one. */
export const updateArticleRequestSchema = z
  .object({
    title: articleTitleSchema.optional(),
    body: articleBodySchema.optional(),
    categoryId: idSchema.optional(),
    isPublished: z.boolean().optional(),
    isInternal: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'Change at least one field.',
  });
export type UpdateArticleRequest = z.infer<typeof updateArticleRequestSchema>;

/** "true" in a query string becomes `true`; anything else (or nothing) `false`. */
const flagSchema = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

export const articleListQuerySchema = paginationQuerySchema.extend({
  /** Words to search for in the title and the text; the best matches come first. */
  q: z.string().trim().max(SEARCH_MAX_LENGTH).optional(),
  /** Only the articles of this category. */
  categoryId: idQuerySchema.optional(),
  /** Puts the articles of this category first among equally good matches (suggestions). */
  preferCategoryId: idQuerySchema.optional(),
  /** Leave out drafts (for suggestions and links, which must lead to something readable). */
  publishedOnly: flagSchema,
  /** Leave out internal articles (a link in a public comment: the requester must be able to read it). */
  publicOnly: flagSchema,
  /**
   * Any of the words is enough, the articles with the most of them first. For suggestions
   * while a ticket's title is typed: a sentence ("my keyboard repeats every key") rarely
   * has all its words in one article. Without it, every word must appear.
   */
  anyWord: flagSchema,
});
export type ArticleListQuery = z.infer<typeof articleListQuerySchema>;

const categoryRefSchema = z.object({ id: idSchema, name: z.string() });

/** An article in a list: everything but the text, plus a short summary of it. */
export const articleListItemSchema = z.object({
  id: idSchema,
  title: z.string(),
  category: categoryRefSchema,
  isPublished: z.boolean(),
  isInternal: z.boolean(),
  /** The start of the text without the Markdown signs, at most about 160 characters. */
  summary: z.string(),
  updatedAt: z.string(),
});
export type ArticleListItem = z.infer<typeof articleListItemSchema>;

export const articlePageSchema = pageSchema(articleListItemSchema);

export const articleSchema = articleListItemSchema.extend({
  body: z.string(),
  createdBy: personSchema,
  updatedBy: personSchema,
  createdAt: z.string(),
  /** What this person may do with it, worked out by the API (like a ticket's actions). */
  actions: z.object({ canEdit: z.boolean(), canDelete: z.boolean() }),
});
export type Article = z.infer<typeof articleSchema>;

/**
 * A short plain-text summary of an article's Markdown: the signs that only format
 * (#, *, _, `, >, list markers, link targets) are dropped, spaces are squeezed, and the
 * text is cut at a word near `length` characters.
 */
export function summarize(markdown: string, length = 160): string {
  const plain = markdown
    // Pictures go entirely; a link keeps its text: [text](address) -> text.
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    // Signs at the start of a line: headings, quotes, list markers, task boxes.
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '')
    // Signs around words: bold, italic, code, strike-through.
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= length) return plain;
  const cut = plain.slice(0, length);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > length / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
