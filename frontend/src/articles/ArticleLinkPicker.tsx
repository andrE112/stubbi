import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { ArticleListItem } from '@stubbi/shared';
import { articlePath } from '../api/articles.ts';
import { useArticleSearch } from './useArticleSearch.ts';
import styles from './ArticleLinkPicker.module.scss';

type ArticleLinkPickerProps = {
  /** Only articles everyone can read: for a public reply, which the requester reads. */
  publicOnly: boolean;
  /** Called with the Markdown link to put into the text. */
  onPick: (link: string) => void;
  onClose: () => void;
};

/**
 * The Markdown link to an article: `[How to reset your VPN](/help/12)`. Brackets in the
 * title would end the link's text early, so they get a backslash, as Markdown expects.
 */
export function articleLink(article: Pick<ArticleListItem, 'id' | 'title'>): string {
  const text = article.title.replace(/([[\]\\])/g, '\\$1');
  return `[${text}](${articlePath(article.id)})`;
}

/**
 * A small search box under the editor's toolbar for linking a knowledge base article in
 * a reply (F-19). Only published articles; in a public reply only those the requester may
 * read too. Choosing one puts its link into the text where the cursor was. Escape closes it.
 */
export function ArticleLinkPicker({ publicOnly, onPick, onClose }: ArticleLinkPickerProps) {
  const [text, setText] = useState('');
  const filters = useMemo(() => ({ publishedOnly: true, publicOnly, pageSize: 5 }), [publicOnly]);
  const articles = useArticleSearch(text, filters);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    // The Escape key also closes a dialog the editor may be in: this one comes first.
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }

  return (
    <div className={styles.picker} onKeyDown={handleKeyDown}>
      <label htmlFor={inputId} className={styles.label}>
        {publicOnly ? 'Link a help article (the requester can read these)' : 'Link a help article'}
      </label>
      <div className={styles.row}>
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          value={text}
          placeholder="Search by title or words in it"
          onChange={(event) => setText(event.target.value)}
          className={styles.input}
        />
        <button type="button" className={styles.close} onClick={onClose}>
          Cancel
        </button>
      </div>
      {articles.length > 0 && (
        <ul className={styles.results}>
          {articles.map((article) => (
            <li key={article.id}>
              <button
                type="button"
                className={styles.result}
                onClick={() => onPick(articleLink(article))}
              >
                <span>{article.title}</span>
                <span className={styles.category}>{article.category.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
