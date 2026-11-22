import { useState } from 'react';
import { Link, redirect, useFetcher, useLoaderData } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import type { Article } from '@stubbi/shared';
import { deleteArticle, getArticle } from '../../api/articles.ts';
import { ApiRequestError } from '../../api/client.ts';
import { requireUser } from '../../auth/guards.ts';
import { Button } from '../../components/Button/Button.tsx';
import { Dialog } from '../../components/Dialog/Dialog.tsx';
import { FormActions } from '../../components/FormActions/FormActions.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { Markdown } from '../../components/Markdown/Markdown.tsx';
import { UserName } from '../../components/UserName/UserName.tsx';
import { formatDateTime, formatTimeAgo } from '../../tickets/format.ts';
import { ArticleBadges } from './ArticleBadges.tsx';
import styles from './ArticlePage.module.scss';

/** The article's number from the address; anything else is a page that doesn't exist. */
function articleId(params: LoaderFunctionArgs['params']): number {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Response('Not Found', { status: 404, statusText: 'Not Found' });
  }
  return id;
}

// Every role may open an article it may read; the API answers 404 for the others, which
// the page's error element shows as "not found".
export async function articleLoader({ request, params }: LoaderFunctionArgs): Promise<Article> {
  await requireUser(request);
  return getArticle(articleId(params));
}

/** Deleting (admins): back to the Help page afterwards, since the article is gone. */
export async function articleAction({ params }: ActionFunctionArgs) {
  try {
    await deleteArticle(articleId(params));
    return redirect('/help');
  } catch (error) {
    if (error instanceof ApiRequestError) return { error: error.message };
    throw error;
  }
}

/** One knowledge base article (F-19), with Edit and Delete for those who may. */
export function ArticlePage() {
  const article = useLoaderData<typeof articleLoader>();
  const [deleting, setDeleting] = useState(false);

  return (
    <article className={styles.page}>
      <Link to="/help">Back to Help</Link>

      <header className={styles.header}>
        <h1>{article.title}</h1>
        <p className={styles.meta}>
          <span>{article.category.name}</span>
          <ArticleBadges article={article} />
          <span>
            {'Updated '}
            <time dateTime={article.updatedAt} title={formatDateTime(article.updatedAt)}>
              {formatTimeAgo(article.updatedAt)}
            </time>
            {' by '}
            <UserName user={article.updatedBy} />
          </span>
        </p>
      </header>

      {(article.actions.canEdit || article.actions.canDelete) && (
        <div className={styles.actions} role="group" aria-label="Article actions">
          {article.actions.canEdit && (
            <Link to={`/help/${article.id}/edit`} className={styles.edit}>
              Edit article
            </Link>
          )}
          {article.actions.canDelete && (
            <Button variant="secondary" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          )}
        </div>
      )}

      <div className={styles.body}>
        <Markdown text={article.body} isArticle />
      </div>

      {deleting && <DeleteArticleDialog article={article} onClose={() => setDeleting(false)} />}
    </article>
  );
}

function DeleteArticleDialog({ article, onClose }: { article: Article; onClose: () => void }) {
  const fetcher = useFetcher<typeof articleAction>();
  const busy = fetcher.state !== 'idle';

  return (
    <Dialog open onClose={onClose} title="Delete article">
      <fetcher.Form method="post">
        {fetcher.data?.error && <FormError>{fetcher.data.error}</FormError>}
        <p>
          Delete <strong>{article.title}</strong> for good? Links to it in comments will lead
          nowhere. This cannot be undone.
        </p>
        <FormActions>
          <Button type="submit" disabled={busy}>
            {busy ? 'Deleting…' : 'Delete article'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </FormActions>
      </fetcher.Form>
    </Dialog>
  );
}
