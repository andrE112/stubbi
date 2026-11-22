import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, ReactNode } from 'react';
import { cleanFileName } from '@stubbi/shared';
import { ArticleLinkPicker } from '../../articles/ArticleLinkPicker.tsx';
import { isPictureFile, pictureToken } from '../../tickets/pictures.ts';
import { Markdown } from '../Markdown/Markdown.tsx';
import { applyFormat } from './formatting.ts';
import type { Format } from './formatting.ts';
import { findMentionQuery, mentionToken, safeIdPart, suggestMentions } from './mentions.ts';
import type { MentionCandidate, MentionQuery } from './mentions.ts';
import styles from './MarkdownEditor.module.scss';

type MarkdownEditorProps = {
  id: string;
  /** The form field's name: the text is sent with the form like a normal <textarea>. */
  name: string;
  label: string;
  defaultValue?: string;
  rows?: number;
  placeholder?: string;
  error?: string;
  /** Lets people drop files onto the text box; they are handed over here. */
  onFilesDropped?: (files: File[]) => void;
  /** Shows a paperclip button in the toolbar that calls this (to open the file picker). */
  onAttachClick?: () => void;
  /**
   * Who can be @-mentioned (people, groups, @all, ...). Without them, typing "@" offers
   * nothing.
   */
  mentionCandidates?: MentionCandidate[];
  /**
   * The files chosen to be sent with this text. A picture added to them is placed into
   * the text at the cursor, and the preview shows it (tickets/pictures.ts).
   */
  files?: File[];
  /**
   * Shows a book button in the toolbar for linking a help article (F-19). `publicOnly`
   * offers only articles everyone can read: set it for a public reply.
   */
  articleLinks?: { publicOnly: boolean };
};

// The same empty list every time, for editors without files: a new [] on each render would
// count as a change of `files` and run the effect below after every keystroke.
const NO_FILES: File[] = [];

/**
 * A picture the person has chosen but not sent yet, for the preview. The browser gives the
 * file a temporary address (blob:…) while the picture is shown, and frees it afterwards.
 * A "callback ref" does both: React calls it with the <img> when it appears, and calls the
 * function it returns when the <img> goes away (or the file changes).
 */
function LocalPicture({ file }: { file: File }) {
  const showFile = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      const address = URL.createObjectURL(file);
      img.src = address;
      return () => URL.revokeObjectURL(address);
    },
    [file],
  );
  return <img ref={showFile} alt={file.name} className={styles.picture} />;
}

// Small drawings for the toolbar buttons, 16×16, in the text colour (currentColor).
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className={styles.icon}>
      {children}
    </svg>
  );
}

const line = {
  stroke: 'currentColor',
  strokeWidth: 1.5,
  fill: 'none',
  strokeLinecap: 'round',
} as const;

// The toolbar, in GitHub's order. `label` is what a screen reader says, and the tooltip.
const BUTTONS: { format: Format; label: string; shortcut?: string; icon: ReactNode }[] = [
  { format: 'heading', label: 'Heading', icon: <span className={styles.letter}>H</span> },
  {
    format: 'bold',
    label: 'Bold',
    shortcut: 'Ctrl+B',
    icon: <span className={styles.bold}>B</span>,
  },
  {
    format: 'italic',
    label: 'Italic',
    shortcut: 'Ctrl+I',
    icon: <span className={styles.italic}>I</span>,
  },
  {
    format: 'quote',
    label: 'Quote',
    shortcut: 'Ctrl+Shift+.',
    icon: (
      <Icon>
        <path d="M3 3v10M6 5h7M6 8h7M6 11h5" {...line} />
      </Icon>
    ),
  },
  {
    format: 'code',
    label: 'Code',
    shortcut: 'Ctrl+E',
    icon: (
      <Icon>
        <path d="M5.5 4 2 8l3.5 4M10.5 4 14 8l-3.5 4" {...line} />
      </Icon>
    ),
  },
  {
    format: 'link',
    label: 'Link',
    shortcut: 'Ctrl+K',
    icon: (
      <Icon>
        <path d="M7 9.5a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.8.8" {...line} />
        <path d="M9 6.5a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.8-.8" {...line} />
      </Icon>
    ),
  },
  {
    format: 'numberedList',
    label: 'Numbered list',
    shortcut: 'Ctrl+Shift+7',
    icon: (
      <Icon>
        <path d="M6 4h8M6 8h8M6 12h8M2 3h1v2M2 9.5h1.5L2 11.5h1.5" {...line} />
      </Icon>
    ),
  },
  {
    format: 'bulletList',
    label: 'Bulleted list',
    shortcut: 'Ctrl+Shift+8',
    icon: (
      <Icon>
        <path d="M6 4h8M6 8h8M6 12h8" {...line} />
        <circle cx="2.5" cy="4" r="1" fill="currentColor" />
        <circle cx="2.5" cy="8" r="1" fill="currentColor" />
        <circle cx="2.5" cy="12" r="1" fill="currentColor" />
      </Icon>
    ),
  },
  {
    format: 'taskList',
    label: 'Task list',
    icon: (
      <Icon>
        <rect x="1.5" y="2.5" width="4" height="4" rx="1" {...line} />
        <path d="m2.3 11 1 1 1.8-2.2M8 4.5h6M8 11h6" {...line} />
      </Icon>
    ),
  },
];

/**
 * The keyboard shortcuts, the same as on GitHub. Ctrl on Windows and Linux, Cmd on a Mac
 * (`metaKey`). Letters are read from `event.key`, so they follow the keyboard layout;
 * with Shift, `event.code` names the physical key, since Shift+7 types "/" or "&"
 * depending on the layout.
 */
function shortcutFormat(event: KeyboardEvent): Format | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  if (event.shiftKey) {
    if (event.code === 'Period') return 'quote';
    if (event.code === 'Digit7') return 'numberedList';
    if (event.code === 'Digit8') return 'bulletList';
    return null;
  }
  switch (event.key.toLowerCase()) {
    case 'b':
      return 'bold';
    case 'i':
      return 'italic';
    case 'k':
      return 'link';
    case 'e':
      return 'code';
    default:
      return null;
  }
}

/**
 * A text box for Markdown with a formatting toolbar and a preview, like the comment box
 * on GitHub. "Write" shows the text box, "Preview" shows the text as it will look.
 *
 * The text is kept in React state (a "controlled" textarea), because the preview needs
 * it while the person types. The textarea keeps its `name`, so the surrounding form still
 * sends it. To empty the editor, the form gives it a new `key`: React then builds a fresh
 * editor with `defaultValue` again.
 *
 * Given `mentionCandidates`, typing "@" lists them under the text box (people, groups,
 * @all, ...), and picking one writes a mention of it (mentions.ts).
 */
export function MarkdownEditor({
  id,
  name,
  label,
  defaultValue = '',
  rows = 6,
  placeholder,
  error,
  onFilesDropped,
  onAttachClick,
  mentionCandidates = [],
  files = NO_FILES,
  articleLinks,
}: MarkdownEditorProps) {
  const [text, setText] = useState(defaultValue);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  // Where the cursor was when "Link an article" was opened: the search box takes the
  // focus, and the link goes back to that place.
  const [linkingAt, setLinkingAt] = useState<{ start: number; end: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Where the selection should be after a toolbar button changed the text. It can only be
  // set once React has put the new text into the textarea, hence the layout effect below.
  const pendingSelection = useRef<{ start: number; end: number } | null>(null);
  const errorId = `${id}-error`;

  // The "@..." being typed, and which suggestion is highlighted (moved with the arrow keys).
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  // Whether the arrow keys were used in this list. Right after a bare "@" every participant
  // fits, so Enter only picks someone once a letter was typed or a person chosen with the
  // arrows; otherwise it makes a line break as usual. (Tab always picks.)
  const [moved, setMoved] = useState(false);
  // The "@" whose suggestions were closed with Escape: they stay closed until the cursor
  // leaves that "@word".
  const dismissedAt = useRef<number | null>(null);
  const suggestions = mention ? suggestMentions(mentionCandidates, mention.query) : [];
  const suggesting = tab === 'write' && suggestions.length > 0;
  // The candidate Tab or Enter would pick (the first one if the list got shorter).
  const activeCandidate: MentionCandidate | undefined = suggestions[highlighted] ?? suggestions[0];
  const listId = `${id}-mentions`;
  // An element's id may not contain every character a key might, hence safeIdPart().
  const optionId = (candidate: MentionCandidate) => `${id}-mention-${safeIdPart(candidate.key)}`;

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    const selection = pendingSelection.current;
    if (!textarea || !selection) return;
    pendingSelection.current = null;
    textarea.focus();
    textarea.setSelectionRange(selection.start, selection.end);
  }, [text]);

  /**
   * Replaces the characters from `from` up to `to` with `insert`, then selects `start`
   * up to `end` (counted in the new text). The toolbar and the mentions both use it.
   */
  function replaceRange(from: number, to: number, insert: string, start: number, end: number) {
    const textarea = textareaRef.current;
    if (!textarea) return;

    // execCommand('insertText') changes the text the way typing does, so the browser's
    // own undo and redo (Ctrl+Z, Ctrl+Y) include the change. It is an old browser feature
    // but the only one that does this; GitHub's editor uses it too. The browser then
    // reports the new text through onChange, like any typing.
    textarea.focus();
    textarea.setSelectionRange(from, to);
    // Only while the text box really has the focus: a hidden one (the preview is showing)
    // can't take it, and the browser would type into whatever has it instead.
    const inserted =
      document.activeElement === textarea &&
      typeof document.execCommand === 'function' &&
      document.execCommand('insertText', false, insert);
    if (inserted) {
      textarea.setSelectionRange(start, end);
      return;
    }
    // Where the browser can't (e.g. in the tests), the text is replaced directly; undo
    // then doesn't reach this change.
    pendingSelection.current = { start, end };
    setText(text.slice(0, from) + insert + text.slice(to));
  }

  function format(kind: Format) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const next = applyFormat(
      { text, start: textarea.selectionStart, end: textarea.selectionEnd },
      kind,
    );

    // Only the part that really changes is replaced: everything before the first and
    // after the last difference stays as it is.
    let from = 0;
    while (from < text.length && text[from] === next.text[from]) from += 1;
    let tail = 0;
    while (
      tail < text.length - from &&
      tail < next.text.length - from &&
      text[text.length - 1 - tail] === next.text[next.text.length - 1 - tail]
    ) {
      tail += 1;
    }
    replaceRange(
      from,
      text.length - tail,
      next.text.slice(from, next.text.length - tail),
      next.start,
      next.end,
    );
  }

  // Looks for an "@word" at the cursor again, after typing or moving the cursor. With a
  // selection (more than just the cursor), or nobody to mention, there is none.
  function updateMention(textarea: HTMLTextAreaElement) {
    const { value, selectionStart, selectionEnd } = textarea;
    let next =
      mentionCandidates.length > 0 && selectionStart === selectionEnd
        ? findMentionQuery(value, selectionStart)
        : null;
    // Closed with Escape: stays closed while the cursor is in that same "@word".
    if (next && next.start === dismissedAt.current) next = null;
    else dismissedAt.current = null;
    // The same "@word" as before keeps its highlighted person; a new one starts at the top.
    if (next?.start === mention?.start && next?.query === mention?.query) return;
    setMention(next);
    setHighlighted(0);
    setMoved(false);
  }

  // Replaces the "@query" with the mention, plus a space to keep writing.
  function pickMention(candidate: MentionCandidate) {
    if (!mention) return;
    const insert = `${mentionToken(candidate)} `;
    const cursor = mention.start + insert.length;
    replaceRange(mention.start, mention.start + 1 + mention.query.length, insert, cursor, cursor);
    setMention(null);
  }

  // Writes the pictures among newly chosen files into the text where the cursor is, each
  // on a line of its own, like GitHub does with a dropped picture.
  function placePictures(added: File[]) {
    const textarea = textareaRef.current;
    const pictures = added.filter(isPictureFile);
    if (!textarea || pictures.length === 0) return;
    // After the selection, if there is one: selected text is never replaced.
    const at = textarea.selectionEnd;
    const before = at > 0 && text[at - 1] !== '\n' ? '\n' : '';
    const after = at < text.length && text[at] !== '\n' ? '\n' : '';
    const insert = `${before}${pictures.map((file) => pictureToken(file.name)).join('\n')}${after}`;
    const cursor = at + insert.length;
    replaceRange(at, at, insert, cursor, cursor);
  }

  // Takes out the lines of pictures whose files were removed from the list again, so no
  // "[name]" without a picture is left in the text.
  function removePictures(removed: File[]) {
    let next = text;
    for (const file of removed.filter(isPictureFile)) {
      const token = pictureToken(file.name);
      next = next.split(`${token}\n`).join('').split(token).join('');
    }
    if (next !== text) setText(next);
  }

  // When files are added (dropped here, or chosen with the file picker), their pictures
  // go into the text; when one is removed, its line goes too. `seenFiles` remembers the
  // list from before, to tell what changed.
  // useEffectEvent: the effect runs only when `files` changes, but placeNew always sees
  // the latest text and cursor (a plain function inside the effect would see old ones).
  const seenFiles = useRef(files);
  const placeNew = useEffectEvent((current: File[]) => {
    const added = current.filter((file) => !seenFiles.current.includes(file));
    const removed = seenFiles.current.filter((file) => !current.includes(file));
    seenFiles.current = current;
    // The file list only ever gains or loses files in one change, never both.
    if (added.length > 0) placePictures(added);
    else removePictures(removed);
  });
  useEffect(() => placeNew(files), [files]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Ctrl+Enter sends the form, as on GitHub. requestSubmit() works like clicking the
    // form's submit button, so the form's own checks and handlers run.
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
      return;
    }
    // While suggestions show, the arrow keys move through them, Tab or Enter picks the
    // highlighted person and Escape closes the list. preventDefault() stops the keys'
    // usual effect (moving the cursor, a line break, leaving the field, closing a dialog).
    if (suggesting) {
      const plain = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        // `%` wraps around: down from the last person goes back to the first.
        setHighlighted((highlighted + step + suggestions.length) % suggestions.length);
        setMoved(true);
        return;
      }
      const enterPicks = event.key === 'Enter' && (mention?.query !== '' || moved);
      if ((enterPicks || event.key === 'Tab') && plain) {
        event.preventDefault();
        if (activeCandidate) pickMention(activeCandidate);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        dismissedAt.current = mention?.start ?? null;
        setMention(null);
        return;
      }
    }
    const kind = shortcutFormat(event);
    if (kind) {
      // Stops the browser's own meaning of the keys (e.g. Ctrl+K: search, Ctrl+E: address bar).
      event.preventDefault();
      format(kind);
    }
  }

  // Dragging files over the box: `dataTransfer.types` says what is being dragged.
  // preventDefault() stops the browser's own handling, which would open the file in the
  // tab and lose the text written so far. Editors that take files show the drop zone and
  // hand the files over; the others simply ignore a dropped file.
  function handleDragOver(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (onFilesDropped) setDragging(true);
  }

  // Leaving the box, not just moving from the text box onto the toolbar inside it
  // (`relatedTarget` is where the pointer went).
  function handleDragLeave(event: DragEvent) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  }

  function handleDrop(event: DragEvent) {
    setDragging(false);
    if (event.dataTransfer.files.length === 0) return;
    event.preventDefault();
    onFilesDropped?.(Array.from(event.dataTransfer.files));
  }

  const boxClass = [styles.box, dragging && styles.dragging, error && styles.invalid]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div
        className={boxClass}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className={styles.header}>
          {/* These names must not contain the field's label: a search for the label
              ("Description") should find only the text box. */}
          {/* Write and Preview look like tabs but are toggle buttons: `aria-pressed` tells
              a screen reader which one is on. (Real ARIA tabs would also need arrow-key
              navigation and tab panels, which two views don't need.) A role="group" with a
              name only groups the buttons for screen readers. */}
          <div role="group" aria-label="Write or preview" className={styles.tabs}>
            <button
              type="button"
              aria-pressed={tab === 'write'}
              className={styles.tab}
              onClick={() => setTab('write')}
            >
              Write
            </button>
            <button
              type="button"
              aria-pressed={tab === 'preview'}
              className={styles.tab}
              onClick={() => setTab('preview')}
            >
              Preview
            </button>
          </div>

          {/* A plain group, not role="toolbar": a toolbar promises moving between its
              buttons with the arrow keys; here each button is reached with Tab. */}
          {tab === 'write' && (
            <div role="group" aria-label="Formatting" className={styles.toolbar}>
              {BUTTONS.map((button) => (
                <button
                  key={button.format}
                  type="button"
                  aria-label={button.label}
                  title={button.shortcut ? `${button.label} (${button.shortcut})` : button.label}
                  // Tells screen readers about the shortcut too.
                  aria-keyshortcuts={button.shortcut?.replace('Ctrl', 'Control')}
                  className={styles.tool}
                  onClick={() => format(button.format)}
                >
                  {button.icon}
                </button>
              ))}
              {articleLinks && (
                <button
                  type="button"
                  aria-label="Link a help article"
                  title="Link a help article"
                  aria-expanded={linkingAt !== null}
                  className={styles.tool}
                  onClick={() => {
                    const textarea = textareaRef.current;
                    if (linkingAt || !textarea) {
                      setLinkingAt(null);
                      return;
                    }
                    setLinkingAt({ start: textarea.selectionStart, end: textarea.selectionEnd });
                  }}
                >
                  <Icon>
                    <path
                      d="M3 2.5h7.5a1.5 1.5 0 0 1 1.5 1.5v9.5H4.5A1.5 1.5 0 0 1 3 12V2.5ZM3 12a1.5 1.5 0 0 1 1.5-1.5H12M6 5.5h3.5"
                      {...line}
                    />
                  </Icon>
                </button>
              )}
              {onAttachClick && (
                <button
                  type="button"
                  aria-label="Attach files"
                  title="Attach files"
                  className={styles.tool}
                  onClick={onAttachClick}
                >
                  <Icon>
                    <path
                      d="M13 7.5 8 12.5a3.2 3.2 0 0 1-4.5-4.5l5.3-5.3a2.1 2.1 0 0 1 3 3L6.6 10.9a1 1 0 0 1-1.5-1.5L10 4.5"
                      {...line}
                    />
                  </Icon>
                </button>
              )}
            </div>
          )}
        </div>

        {articleLinks && linkingAt && tab === 'write' && (
          <ArticleLinkPicker
            publicOnly={articleLinks.publicOnly}
            onPick={(link) => {
              const { start, end } = linkingAt;
              setLinkingAt(null);
              replaceRange(start, end, link, start + link.length, start + link.length);
            }}
            onClose={() => {
              setLinkingAt(null);
              textareaRef.current?.focus();
            }}
          />
        )}

        {/* The textarea stays in the page while the preview shows (only hidden), so the form
            still sends its text. */}
        <textarea
          ref={textareaRef}
          id={id}
          name={name}
          rows={rows}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setText(event.currentTarget.value);
            updateMention(event.currentTarget);
          }}
          // The cursor moved (arrow keys, a click), and may have left the "@word".
          onSelect={(event) => updateMention(event.currentTarget)}
          onBlur={() => setMention(null)}
          // Back in the text, the article search closes: the place it saved for the link
          // could change with what is typed now.
          onFocus={() => setLinkingAt(null)}
          onKeyDown={handleKeyDown}
          hidden={tab === 'preview'}
          className={styles.textarea}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          // Tells screen readers that typing "@" can show a list of people, whether it is
          // showing, and which person in it is highlighted.
          aria-autocomplete={mentionCandidates.length > 0 ? 'list' : undefined}
          aria-expanded={mentionCandidates.length > 0 ? suggesting : undefined}
          aria-controls={suggesting ? listId : undefined}
          aria-activedescendant={
            suggesting && activeCandidate ? optionId(activeCandidate) : undefined
          }
        />
        {suggesting && (
          <ul id={listId} role="listbox" aria-label="Mention someone" className={styles.mentions}>
            {suggestions.map((candidate) => (
              <li
                key={candidate.key}
                id={optionId(candidate)}
                role="option"
                aria-selected={candidate === activeCandidate}
                className={styles.mention}
                // onMouseDown instead of onClick, with preventDefault(): a click would first
                // take the focus away from the text box, and the blur close the list.
                onMouseDown={(event) => {
                  event.preventDefault();
                  pickMention(candidate);
                }}
              >
                {candidate.name}
                {/* The space keeps name and detail apart for screen readers too. */}
                {candidate.detail && (
                  <>
                    {' '}
                    <span className={styles.mentionDetail}>{candidate.detail}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {tab === 'preview' && (
          <div className={styles.preview} aria-label="Preview" role="region">
            {text.trim() ? (
              <Markdown
                text={text}
                // Pictures not sent yet come straight from the chosen files.
                renderPicture={(fileName) => {
                  const file = files.find((chosen) => cleanFileName(chosen.name) === fileName);
                  return file && isPictureFile(file) ? <LocalPicture file={file} /> : null;
                }}
              />
            ) : (
              <p className={styles.empty}>Nothing to preview.</p>
            )}
          </div>
        )}

        <p className={styles.footer}>
          Markdown is supported · Ctrl+Enter to submit
          {onFilesDropped && ' · Drop files here to attach them'}
        </p>
      </div>
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
