import { useState } from 'react';
import type { DragEvent, Ref } from 'react';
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
  /** Lets another button open the browser's file dialog (the editor's paperclip). */
  inputRef?: Ref<HTMLInputElement>;
};

// The name a file had before it got a free one ("photo.png" for "photo (2).png"), so the
// same file chosen again is still recognised. A WeakMap holds it without keeping the file
// in memory once nothing else uses it.
const originalNames = new WeakMap<File, string>();

/** The same file chosen twice (same name, size and date) is only kept once. */
function sameFile(a: File, b: File) {
  const nameOf = (file: File) => originalNames.get(file) ?? file.name;
  return nameOf(a) === nameOf(b) && a.size === b.size && a.lastModified === b.lastModified;
}

/**
 * `name`, or if that is taken, "name (2).png", "name (3).png" and so on. Every file of
 * one upload needs its own name: a picture placed in the text is found by it
 * (tickets/pictures.ts).
 */
function freeName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : '';
  let number = 2;
  while (taken.includes(`${base} (${number})${extension}`)) number += 1;
  return `${base} (${number})${extension}`;
}

/**
 * The files already chosen, plus the new ones that aren't in the list yet. A new file
 * whose name is taken by a different file gets a free name (see freeName). A File's name
 * can't be changed, so it is copied into a new File object with the new name.
 */
export function addFiles(current: File[], added: File[]): File[] {
  const result = [...current];
  for (const file of added) {
    if (result.some((chosen) => sameFile(chosen, file))) continue;
    const name = freeName(
      file.name,
      result.map((chosen) => chosen.name),
    );
    if (name === file.name) {
      result.push(file);
    } else {
      const renamed = new File([file], name, { type: file.type, lastModified: file.lastModified });
      originalNames.set(renamed, file.name);
      result.push(renamed);
    }
  }
  return result;
}

/**
 * A file picker for attachments: the browser's own file input, plus the list of chosen
 * files and their sizes, and a message as soon as a file breaks one of the upload rules.
 * Files can also be dragged onto it. Every choice or drop adds files to the list, and
 * each file has a "Remove" button, so files can be collected from several folders.
 *
 * It is a "controlled" component: it doesn't remember the files itself but shows the
 * `files` it is given and reports a new choice through `onChange`. That way the form
 * around it has the files at hand to send, and can empty the list after a success.
 * The <input> has no `name`, so the browser never adds the files to a form by itself.
 */
export function FileInput({ id, label, files, onChange, error, inputRef }: FileInputProps) {
  const [dragging, setDragging] = useState(false);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  // The browser's own check comes first: it is about the files chosen right now, while an
  // API message may be about an earlier choice.
  const message = checkAttachments(files) ?? error;

  // See MarkdownEditor.tsx: preventDefault() allows dropping files here instead of the
  // browser opening them.
  function handleDragOver(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setDragging(true);
  }

  // Only when the pointer really leaves the picker, not when it moves onto the list inside.
  function handleDragLeave(event: DragEvent) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  }

  function handleDrop(event: DragEvent) {
    setDragging(false);
    if (event.dataTransfer.files.length === 0) return;
    event.preventDefault();
    onChange(addFiles(files, Array.from(event.dataTransfer.files)));
  }

  return (
    <div
      className={dragging ? `${styles.field} ${styles.dragging}` : styles.field}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <p id={hintId} className={styles.hint}>
        {`Up to ${MAX_ATTACHMENTS_PER_UPLOAD} files of at most ${formatFileSize(MAX_ATTACHMENT_BYTES)} each: images, PDF, text, Office documents or ZIP. You can also drop files here.`}
      </p>
      <input
        ref={inputRef}
        id={id}
        type="file"
        multiple
        // Only offers the allowed types in the browser's file dialog. It is a hint, not
        // a check: the person can still pick "All files", hence checkAttachments().
        accept={ATTACHMENT_ACCEPT}
        className={styles.input}
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? `${hintId} ${errorId}` : hintId}
        onChange={(event) => {
          // `files` is a FileList, a list-like object; Array.from turns it into an array.
          onChange(addFiles(files, Array.from(event.currentTarget.files ?? [])));
          // Empties the input itself, so choosing the same file again (after removing it)
          // still counts as a change. The chosen files are in the list, not in the input.
          event.currentTarget.value = '';
        }}
      />
      {files.length > 0 && (
        <ul className={styles.files} aria-label="Chosen files">
          {files.map((file, index) => (
            <li key={`${index}-${file.name}`} className={styles.file}>
              <span>
                {file.name} <span className={styles.size}>({formatFileSize(file.size)})</span>
              </span>
              <button
                type="button"
                className={styles.remove}
                aria-label={`Remove ${file.name}`}
                onClick={() => onChange(files.filter((_, other) => other !== index))}
              >
                Remove
              </button>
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
