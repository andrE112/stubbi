// /articles endpoints: the knowledge base (F-19, docs/api-conventions.md). Every logged-in
// role may call them; the service decides who may read or change which article.
import { Router } from 'express';
import type { ArticleListQuery, CreateArticleRequest, UpdateArticleRequest } from '@stubbi/shared';
import {
  articleListQuerySchema,
  createArticleRequestSchema,
  updateArticleRequestSchema,
} from '@stubbi/shared';
import { parseIdParam } from '../../lib/params.ts';
import { requireAuth, requirePasswordChanged } from '../../middleware/require-auth.ts';
import { validate, validateQuery } from '../../middleware/validate.ts';
import * as articlesService from './articles.service.ts';

export const articlesRouter = Router();

const loggedIn = [requireAuth, requirePasswordChanged];

articlesRouter.get(
  '/articles',
  ...loggedIn,
  validateQuery(articleListQuerySchema),
  async (req, res) => {
    const query = res.locals.query as ArticleListQuery;
    res.status(200).json(await articlesService.listArticles(req.auth!, query));
  },
);

articlesRouter.get('/articles/:id', ...loggedIn, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Article');
  res.status(200).json(await articlesService.getArticle(req.auth!, id));
});

articlesRouter.post(
  '/articles',
  ...loggedIn,
  validate(createArticleRequestSchema),
  async (req, res) => {
    const input = req.body as CreateArticleRequest;
    res.status(201).json(await articlesService.createArticle(req.auth!, input));
  },
);

articlesRouter.patch(
  '/articles/:id',
  ...loggedIn,
  validate(updateArticleRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Article');
    const input = req.body as UpdateArticleRequest;
    res.status(200).json(await articlesService.updateArticle(req.auth!, id, input));
  },
);

articlesRouter.delete('/articles/:id', ...loggedIn, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Article');
  await articlesService.deleteArticle(req.auth!, id);
  res.status(204).end();
});
