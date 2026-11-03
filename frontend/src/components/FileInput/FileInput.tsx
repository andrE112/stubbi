import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_UPLOAD,
} from '@stubbi/shared';
import { checkAttachments } from '../../tickets/attachments.ts';
import { formatFileSize } from '../../tickets/format.ts';
import styles from './FileInput.module.scss';

type FileInputProps = {
  id: string;
  label: string;
  /** The chosen files. The form that uses the picker keeps them and sends them itself. */
  files: File[];
  onChange: (files: File[]) => void;
  /** A message from the API about the files, e.g. after a refused upload. */
  error?: string;
};

/**
 * A file picker for attachments: the browser's own file input, plus the list of chosen
 * files and their sizes, and a message as soon as a file breaks one of the upload rules.
 *
 * It is a "controlled" component: it doesn't remember the files itself but shows the
 * `files` it is given and reports a new choice through `onChange`. That way the form
 * around it has the files at hand to send, and can empty the list after a success.
 * The <input> has no `name`, so the browser never adds the files to a form by itself.
 */
export function FileInput({ id, label, files, onChange, error }: FileInputProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  // The browser's own check comes first: it is about the files chosen right now, while an
  // API message may be about an earlier choice.
  const message = checkAttachments(files) ?? error;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <p id={hintId} className={styles.hint}>
        {`Up to ${MAX_ATTACHMENTS_PER_UPLOAD} files of at most ${formatFileSize(MAX_ATTACHMENT_BYTES)} each: images, PDF, text, Office documents or ZIP.`}
      </p>
      <input
        id={id}
        type="file"
        multiple
        // Only offers the allowed types in the browser's file dialog. It is a hint, not
        // a check: the person can still pick "All files", hence checkAttachments().
        accept={ATTACHMENT_ACCEPT}
        className={styles.input}
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? `${hintId} ${errorId}` : hintId}
        // `files` is a FileList, a list-like object; Array.from turns it into an array.
        onChange={(event) => onChange(Array.from(event.currentTarget.files ?? []))}
      />
      {files.length > 0 && (
        <ul className={styles.files} aria-label="Chosen files">
          {files.map((file, index) => (
            <li key={`${index}-${file.name}`}>
              {file.name} <span className={styles.size}>({formatFileSize(file.size)})</span>
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p id={errorId} className={styles.error}>
          {message}
        </p>
      )}
    </div>
  );
}
