import { articlePageSchema, articleSchema } from '@stubbi/shared';
import type {
  Article,
  ArticleListItem,
  CreateArticleRequest,
  Page,
  UpdateArticleRequest,
} from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around the /api/articles endpoints: the knowledge base (F-19,
// docs/api-conventions.md). The API decides who may read or change which article.

export type ArticleFilters = {
  /** Words to search for; the best matches come first. */
  q?: string;
  categoryId?: number;
  /** Puts the articles of this category first among equally good matches. */
  preferCategoryId?: number;
  /** Leave out drafts. */
  publishedOnly?: boolean;
  /** Leave out internal articles. */
  publicOnly?: boolean;
  /** Any of the words is enough (suggestions); otherwise all must appear. */
  anyWord?: boolean;
  page?: number;
  pageSize?: number;
};

/** GET /api/articles. */
export function listArticles(
  filters: ArticleFilters = {},
  signal?: AbortSignal,
): Promise<Page<ArticleListItem>> {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.categoryId) params.set('categoryId', String(filters.categoryId));
  if (filters.preferCategoryId) params.set('preferCategoryId', String(filters.preferCategoryId));
  if (filters.publishedOnly) params.set('publishedOnly', 'true');
  if (filters.publicOnly) params.set('publicOnly', 'true');
  if (filters.anyWord) params.set('anyWord', 'true');
  if (filters.page && filters.page > 1) params.set('page', String(filters.page));
  if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
  const query = params.toString();
  return apiFetch(query ? `/articles?${query}` : '/articles', articlePageSchema, { signal });
}

/** GET /api/articles/:id. One the person may not read answers 404. */
export function getArticle(id: number): Promise<Article> {
  return apiFetch(`/articles/${id}`, articleSchema);
}

function sendJson(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

/** POST /api/articles (Support, Admin). */
export function createArticle(data: CreateArticleRequest): Promise<Article> {
  return apiFetch('/articles', articleSchema, sendJson('POST', data));
}

/** PATCH /api/articles/:id: only the fields that change (Support, Admin). */
export function updateArticle(id: number, data: UpdateArticleRequest): Promise<Article> {
  return apiFetch(`/articles/${id}`, articleSchema, sendJson('PATCH', data));
}

/** DELETE /api/articles/:id (Admin). */
export function deleteArticle(id: number): Promise<void> {
  return apiFetch<void>(`/articles/${id}`, { parse: () => undefined }, { method: 'DELETE' });
}

/** Where an article can be read in the app; links in comments use this address. */
export function articlePath(id: number): string {
  return `/help/${id}`;
}
