import { useLayoutEffect, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { Markdown } from '../Markdown/Markdown.tsx';
import { applyFormat } from './formatting.ts';
import type { Format } from './formatting.ts';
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
};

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
const BUTTONS: { format: Format; label: string; icon: ReactNode }[] = [
  { format: 'heading', label: 'Heading', icon: <span className={styles.letter}>H</span> },
  { format: 'bold', label: 'Bold', icon: <span className={styles.bold}>B</span> },
  { format: 'italic', label: 'Italic', icon: <span className={styles.italic}>I</span> },
  {
    format: 'quote',
    label: 'Quote',
    icon: (
      <Icon>
        <path d="M3 3v10M6 5h7M6 8h7M6 11h5" {...line} />
      </Icon>
    ),
  },
  {
    format: 'code',
    label: 'Code',
    icon: (
      <Icon>
        <path d="M5.5 4 2 8l3.5 4M10.5 4 14 8l-3.5 4" {...line} />
      </Icon>
    ),
  },
  {
    format: 'link',
    label: 'Link',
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
    icon: (
      <Icon>
        <path d="M6 4h8M6 8h8M6 12h8M2 3h1v2M2 9.5h1.5L2 11.5h1.5" {...line} />
      </Icon>
    ),
  },
  {
    format: 'bulletList',
    label: 'Bulleted list',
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
 * A text box for Markdown with a formatting toolbar and a preview, like the comment box
 * on GitHub. "Write" shows the text box, "Preview" shows the text as it will look.
 *
 * The text is kept in React state (a "controlled" textarea), because the preview needs
 * it while the person types. The textarea keeps its `name`, so the surrounding form still
 * sends it. To empty the editor, the form gives it a new `key`: React then builds a fresh
 * editor with `defaultValue` again.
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
}: MarkdownEditorProps) {
  const [text, setText] = useState(defaultValue);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [dragging, setDragging] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Where the selection should be after a toolbar button changed the text. It can only be
  // set once React has put the new text into the textarea, hence the layout effect below.
  const pendingSelection = useRef<{ start: number; end: number } | null>(null);
  const errorId = `${id}-error`;

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    const selection = pendingSelection.current;
    if (!textarea || !selection) return;
    pendingSelection.current = null;
    textarea.focus();
    textarea.setSelectionRange(selection.start, selection.end);
  }, [text]);

  function format(kind: Format) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const next = applyFormat(
      { text, start: textarea.selectionStart, end: textarea.selectionEnd },
      kind,
    );
    pendingSelection.current = { start: next.start, end: next.end };
    setText(next.text);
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
          <div role="tablist" aria-label="Write or preview" className={styles.tabs}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'write'}
              className={styles.tab}
              onClick={() => setTab('write')}
            >
              Write
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'preview'}
              className={styles.tab}
              onClick={() => setTab('preview')}
            >
              Preview
            </button>
          </div>

          {tab === 'write' && (
            <div role="toolbar" aria-label="Formatting" className={styles.toolbar}>
              {BUTTONS.map((button) => (
                <button
                  key={button.format}
                  type="button"
                  aria-label={button.label}
                  title={button.label}
                  className={styles.tool}
                  onClick={() => format(button.format)}
                >
                  {button.icon}
                </button>
              ))}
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

        {/* The textarea stays in the page while the preview shows (only hidden), so the form
            still sends its text. */}
        <textarea
          ref={textareaRef}
          id={id}
          name={name}
          rows={rows}
          placeholder={placeholder}
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
          hidden={tab === 'preview'}
          className={styles.textarea}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        {tab === 'preview' && (
          <div className={styles.preview} aria-label="Preview" role="region">
            {text.trim() ? (
              <Markdown text={text} />
            ) : (
              <p className={styles.empty}>Nothing to preview.</p>
            )}
          </div>
        )}

        <p className={styles.footer}>
          Markdown is supported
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
