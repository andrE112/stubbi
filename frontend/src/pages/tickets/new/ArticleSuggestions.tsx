import { useMemo } from 'react';
import { articlePath } from '../../../api/articles.ts';
import { useArticleSearch } from '../../../articles/useArticleSearch.ts';
import styles from './ArticleSuggestions.module.scss';

type ArticleSuggestionsProps = {
  /** What has been typed as the ticket's title so far. */
  title: string;
  /** The category chosen so far, if any: its articles come first. */
  categoryId: number | undefined;
};

/**
 * "Maybe this helps" under the New ticket form's title (F-19): up to three published,
 * public articles that match what is being typed. They open in a new tab, so nothing typed
 * into the form is lost; the ticket can still be created as usual.
 */
export function ArticleSuggestions({ title, categoryId }: ArticleSuggestionsProps) {
  // A stable object (see useArticleSearch): it only changes with the category.
  const filters = useMemo(
    // A title is a sentence, not search words: any of its words is enough, and the
    // articles sharing the most of them come first.
    () => ({
      publishedOnly: true,
      publicOnly: true,
      anyWord: true,
      preferCategoryId: categoryId,
      pageSize: 3,
    }),
    [categoryId],
  );
  const articles = useArticleSearch(title, filters);

  return (
    // role="status" lets a screen reader say that suggestions appeared, without moving
    // the focus away from the title. This "live region" stays on the page while it is
    // empty: one that appears together with its text is often not read out.
    <div aria-label="Help articles" role="status">
      {articles.length > 0 && (
        <div className={styles.box}>
          <p className={styles.heading}>Maybe this helps:</p>
          <ul className={styles.list}>
            {articles.map((article) => (
              <li key={article.id}>
                <a href={articlePath(article.id)} target="_blank" rel="noopener noreferrer">
                  {article.title}
                </a>
                <span className={styles.summary}>{article.summary}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
