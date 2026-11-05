import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import styles from './Markdown.module.scss';

// Shows text that people wrote in Markdown (comments, descriptions) as formatted text.
//
// Markdown is a way to format plain text with a few signs: **bold**, _italic_, "- " for a
// list item, "> " for a quote and so on (docs/vision-and-features.md, F-12).
// react-markdown turns that text into React elements directly. It never puts the text into
// the page as HTML, so whatever someone writes can't run as code in another person's
// browser:
// - raw HTML in the text (`<script>`, `<img onerror=...>`) is dropped (`skipHtml`),
// - links to "javascript:" and similar addresses are removed by react-markdown itself,
// - images are not loaded: an image from another website would tell that website who
//   opened the ticket. Only their description (alt text) is shown, see `img` below.
// remark-gfm adds the "GitHub Flavored Markdown" extras: task lists (- [ ] / - [x]),
// ~~strikethrough~~, tables and plain web addresses that become links.

// A mention of a person, as the editor writes it: [@Sam Support](mention:3)
// (components/MarkdownEditor/mentions.ts). Only "mention:" and digits, nothing else.
const MENTION_ADDRESS = /^mention:\d+$/;

// react-markdown passes every address through this before using it. Mentions are let
// through as they are; every other address gets react-markdown's own safety check, which
// removes "javascript:", "data:" and the like.
function urlTransform(url: string): string {
  return MENTION_ADDRESS.test(url) ? url : defaultUrlTransform(url);
}

// The page already uses <h1> for the ticket's title and <h2> for its sections. A heading
// inside a comment must not compete with those, so every Markdown heading becomes a
// small heading (h4 to h6), keeping the order of their levels.
const components: Components = {
  h1: ({ children }) => <h4 className={styles.heading}>{children}</h4>,
  h2: ({ children }) => <h4 className={styles.heading}>{children}</h4>,
  h3: ({ children }) => <h5 className={styles.heading}>{children}</h5>,
  h4: ({ children }) => <h6 className={styles.heading}>{children}</h6>,
  h5: ({ children }) => <h6 className={styles.heading}>{children}</h6>,
  h6: ({ children }) => <h6 className={styles.heading}>{children}</h6>,
  // Links open in a new tab, so the ticket stays open. `noopener noreferrer` keeps the
  // other website from reaching back into Stubbi's tab or learning the ticket's address.
  // A link whose address react-markdown removed as unsafe (e.g. "javascript:") has no
  // `href` left: it is shown as plain text instead of a link that goes nowhere.
  // A mention is no link at all: it shows the name ("@Sam Support") highlighted.
  a: ({ href, children }) =>
    href && MENTION_ADDRESS.test(href) ? (
      <span className={styles.mention}>{children}</span>
    ) : href ? (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    ) : (
      <>{children}</>
    ),
  // ![description](address) shows only the description, in brackets; the image itself is
  // never requested. (Files belong in attachments, which need a login to download.)
  img: ({ alt }) => (alt ? <span className={styles.imageAlt}>[{alt}]</span> : null),
};

type MarkdownProps = {
  /** The text as it was written, with its Markdown signs. */
  text: string;
  className?: string;
};

export function Markdown({ text, className }: MarkdownProps) {
  return (
    <div className={[styles.markdown, className].filter(Boolean).join(' ')}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={components}
        urlTransform={urlTransform}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
