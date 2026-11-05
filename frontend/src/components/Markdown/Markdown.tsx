import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import type { Components } from 'react-markdown';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import remarkGfm from 'remark-gfm';
import { parseMentionAddress } from '@stubbi/shared';
import { isPictureAddress, pictureName } from '../../tickets/pictures.ts';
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
// - images from other websites are not loaded: they would tell that website who opened
//   the ticket. Only their description (alt text) is shown, see `img` below. Pictures
//   attached to the ticket are the exception (tickets/pictures.ts): they come from Stubbi
//   itself, after a login.
// remark-gfm adds the "GitHub Flavored Markdown" extras: task lists (- [ ] / - [x]),
// ~~strikethrough~~, tables and plain web addresses that become links.

// A mention, as the editor writes it: [@Sam Support](mention:3),
// [@Network team](mention:group:3), [@all](mention:all) or [@Support](mention:role:SUPPORT).
// parseMentionAddress (shared/src/mentions.ts) knows exactly these forms and nothing else,
// so "mention:javascript:..." is no mention.
function isMentionAddress(url: string): boolean {
  return parseMentionAddress(url) !== null;
}

// react-markdown passes every address through this before using it. Mentions and
// attached pictures are let through as they are; every other address gets react-markdown's
// own safety check, which removes "javascript:", "data:" and the like.
function urlTransform(url: string): string {
  return isMentionAddress(url) || isPictureAddress(url) ? url : defaultUrlTransform(url);
}

// The page already uses <h1> for the ticket's title and <h2> for its sections. A heading
// inside a comment must not compete with those, so every Markdown heading becomes a
// small heading (h4 to h6), keeping the order of their levels.
// ![description](address) shows only the description, in brackets; an image from another
// website is never requested. (Files belong in attachments, which need a login.)
function altText(alt: string | undefined) {
  return alt ? <span className={styles.imageAlt}>[{alt}]</span> : null;
}

// The page's way of showing an attached picture (the `renderPicture` prop). It reaches
// the picture below through a context, so `components` can stay the same object all the
// time: a new `img` function on each render would be a new kind of element to React, which
// would then rebuild every picture (and load it again) whenever the text renders.
const PictureContext = createContext<MarkdownProps['renderPicture']>(undefined);

function Picture({ src, alt }: { src?: string; alt?: string }) {
  const renderPicture = useContext(PictureContext);
  const name = typeof src === 'string' ? pictureName(src) : null;
  return (name !== null && renderPicture?.(name)) || altText(alt);
}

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
  // A mention, of whatever kind, is no link at all: it shows the name ("@Sam Support",
  // "@Network team", "@all") highlighted. A picture's address written as a link
  // ([text](attachment:a.png)) shows just the text.
  a: ({ href, children }) => {
    if (href && isMentionAddress(href)) {
      return <span className={styles.mention}>{children}</span>;
    }
    if (!href || isPictureAddress(href)) return <>{children}</>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    );
  },
  // An attached picture placed in the text, or the description of any other image.
  img: Picture,
};

type MarkdownProps = {
  /** The text as it was written, with its Markdown signs. */
  text: string;
  className?: string;
  /**
   * Shows an attached picture placed in the text (![name](attachment:name)), found by its
   * file name. Without it, or when it returns null (no such file), the name is shown in
   * brackets instead.
   */
  renderPicture?: (fileName: string) => ReactNode;
};

export function Markdown({ text, className, renderPicture }: MarkdownProps) {
  return (
    <div className={[styles.markdown, className].filter(Boolean).join(' ')}>
      <PictureContext value={renderPicture}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          skipHtml
          components={components}
          urlTransform={urlTransform}
        >
          {text}
        </ReactMarkdown>
      </PictureContext>
    </div>
  );
}
