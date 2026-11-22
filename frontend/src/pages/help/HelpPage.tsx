import { Form, Link, useLoaderData, useNavigation, useSearchParams } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { SEARCH_MAX_LENGTH } from '@stubbi/shared';
import type { ArticleListItem } from '@stubbi/shared';
import { articlePath, listArticles } from '../../api/articles.ts';
import { requireUser } from '../../auth/guards.ts';
import { Button } from '../../components/Button/Button.tsx';
import { Pagination } from '../../components/Pagination/Pagination.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { ArticleBadges } from './ArticleBadges.tsx';
import styles from './HelpPage.module.scss';

/** How many articles one page shows. A help desk's knowledge base fits on one or two. */
const PAGE_SIZE = 100;

// Every role may read the knowledge base; the API decides which articles each one gets.
// The search and the page number live in the address (/help?q=printer&page=2).
export async function helpLoader({ request }: LoaderFunctionArgs) {
  const user = await requireUser(request);
  const params = new URL(request.url).searchParams;
  const q = params.get('q')?.trim().slice(0, SEARCH_MAX_LENGTH) ?? '';
  const page = Number(params.get('page'));
  const articles = await listArticles({
    q: q || undefined,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize: PAGE_SIZE,
  });
  return { articles, q, isStaff: user.role !== 'REQUESTER' };
}

/**
 * The knowledge base (F-19): every article this person may read, grouped by category, or
 * the best matches of a search. Support and Admin also see drafts and internal articles,
 * marked as such, and can write a new one.
 */
export function HelpPage() {
  const { articles, q, isStaff } = useLoaderData<typeof helpLoader>();
  // While another search loads, the old results stay, dimmed.
  const loading = useNavigation().state === 'loading';
  const [searchParams, setSearchParams] = useSearchParams();

  function changePage(page: number) {
    const next = new URLSearchParams(searchParams);
    if (page > 1) next.set('page', String(page));
    else next.delete('page');
    setSearchParams(next);
  }

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h1>Help</h1>
        {isStaff && (
          <Link to="/help/new" className={styles.newLink}>
            Write an article
          </Link>
        )}
      </div>
      <p className={styles.intro}>
        Answers to common questions. If none of them helps,{' '}
        <Link to="/tickets/new">create a ticket</Link>.
      </p>

      {/* A GET form puts its field into the address (?q=…) and loads the page for it.
          The key builds a fresh field when the search changes (a link, the back button). */}
      <Form method="get" role="search" className={styles.search} key={q}>
        <TextField
          id="help-search"
          name="q"
          label="Search the articles"
          type="search"
          defaultValue={q}
          maxLength={SEARCH_MAX_LENGTH}
        />
        <Button type="submit">Search</Button>
        {q && (
          <Link to="/help" className={styles.clear}>
            Show all
          </Link>
        )}
      </Form>

      <div
        className={loading ? `${styles.results} ${styles.loading}` : styles.results}
        aria-busy={loading}
      >
        {articles.total === 0 ? (
          <p className={styles.empty}>
            {q ? `No article matches "${q}".` : 'There are no articles yet.'}
          </p>
        ) : q ? (
          <>
            <p className={styles.count}>
              {`${articles.total} ${articles.total === 1 ? 'article' : 'articles'}, the best match first`}
            </p>
            <ArticleList articles={articles.items} showCategory />
          </>
        ) : (
          <ByCategory articles={articles.items} />
        )}
      </div>

      {articles.total > articles.pageSize && (
        <Pagination
          page={articles.page}
          pageSize={articles.pageSize}
          total={articles.total}
          onPageChange={changePage}
        />
      )}
    </div>
  );
}

/** The articles grouped under their categories, in the order the API sends them. */
function ByCategory({ articles }: { articles: ArticleListItem[] }) {
  const groups: { name: string; articles: ArticleListItem[] }[] = [];
  for (const article of articles) {
    const last = groups.at(-1);
    if (last?.name === article.category.name) last.articles.push(article);
    else groups.push({ name: article.category.name, articles: [article] });
  }
  return groups.map((group) => (
    <section key={group.name} aria-label={group.name} className={styles.group}>
      <h2>{group.name}</h2>
      <ArticleList articles={group.articles} />
    </section>
  ));
}

function ArticleList({
  articles,
  showCategory = false,
}: {
  articles: ArticleListItem[];
  showCategory?: boolean;
}) {
  return (
    <ul className={styles.list}>
      {articles.map((article) => (
        <li key={article.id} className={styles.item}>
          <span className={styles.title}>
            <Link to={articlePath(article.id)}>{article.title}</Link>
            <ArticleBadges article={article} />
          </span>
          {showCategory && <span className={styles.category}>{article.category.name}</span>}
          <span className={styles.summary}>{article.summary}</span>
        </li>
      ))}
    </ul>
  );
}
