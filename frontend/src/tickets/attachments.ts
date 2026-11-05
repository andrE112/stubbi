import {
  allowedExtension,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_UPLOAD,
  MAX_FILE_NAME_LENGTH,
} from '@stubbi/shared';
import { formatFileSize } from './format.ts';

/**
 * Checks chosen files against the upload rules in shared/src/attachments.ts, the same
 * rules the API applies. Returns the problems as one message, or null when the files are
 * fine. Checking here saves uploading 50 MB only to hear that one file is too big; the
 * API still checks everything again and has the last word.
 */
export function checkAttachments(files: File[]): string | null {
  const problems: string[] = [];

  if (files.length > MAX_ATTACHMENTS_PER_UPLOAD) {
    problems.push(`Choose at most ${MAX_ATTACHMENTS_PER_UPLOAD} files at once.`);
  }
  for (const file of files) {
    if (allowedExtension(file.name) === null) {
      problems.push(`"${file.name}" is not a file type that can be uploaded.`);
    } else if (file.size > MAX_ATTACHMENT_BYTES) {
      problems.push(`"${file.name}" is larger than ${formatFileSize(MAX_ATTACHMENT_BYTES)}.`);
    } else if (file.name.length > MAX_FILE_NAME_LENGTH) {
      problems.push(
        `The name of "${file.name.slice(0, 40)}…" is longer than ${MAX_FILE_NAME_LENGTH} characters.`,
      );
    }
  }

  return problems.length > 0 ? problems.join(' ') : null;
}

/**
 * `name`, or if that is taken, "name (2).png", "name (3).png" and so on. Used where file
 * names must be different: the files chosen for one upload, and the files in a ZIP.
 */
export function freeName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : '';
  let number = 2;
  while (taken.includes(`${base} (${number})${extension}`)) number += 1;
  return `${base} (${number})${extension}`;
}
