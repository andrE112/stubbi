import { z } from 'zod';
import { idSchema } from './ids.ts';

// Files on tickets and comments (F-13, docs/vision-and-features.md).
// The limits and the list of allowed types live here, so the upload form can check a file
// before sending it and the API checks the same rules again.

/** At most 10 MB per file. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** At most 5 files per comment, or per upload to a ticket. */
export const MAX_ATTACHMENTS_PER_UPLOAD = 5;
/** Longer names are refused; the name is only shown and used for the download. */
export const MAX_FILE_NAME_LENGTH = 200;

/**
 * The file types that may be uploaded, by file extension, with the content type the
 * download is sent with. The browser's own claim about a file's type can't be trusted,
 * so the server decides the type from this list (and checks the file's first bytes).
 */
export const ALLOWED_ATTACHMENT_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  log: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
} as const;

export type AllowedExtension = keyof typeof ALLOWED_ATTACHMENT_TYPES;

/** For the file picker's `accept` attribute: ".png,.jpg,...". */
export const ATTACHMENT_ACCEPT = Object.keys(ALLOWED_ATTACHMENT_TYPES)
  .map((extension) => `.${extension}`)
  .join(',');

/** The lower-case extension of a file name if it is on the list, otherwise null. */
export function allowedExtension(fileName: string): AllowedExtension | null {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return null;
  const extension = fileName.slice(dot + 1).toLowerCase();
  return Object.hasOwn(ALLOWED_ATTACHMENT_TYPES, extension)
    ? (extension as AllowedExtension)
    : null;
}

/**
 * The name a file is shown and downloaded with: only the last part of a path ("C:\temp\a.png"
 * and "../a.png" both become "a.png"), without invisible control characters. That includes
 * the characters that flip the reading direction, which could make "piz.pdf" look like a PDF.
 * It lives in shared/ because the page needs it too: a picture placed in a text is found
 * by the name the server stores (docs/api-conventions.md).
 */
export function cleanFileName(name: string): string {
  const baseName = name.split(/[/\\]/).pop() ?? '';
  return baseName.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').trim();
}

/** The content types of pictures: the page shows these inside the text (F-13). */
export const PICTURE_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
];

/** One file as the API describes it. The file itself comes from the download endpoint. */
export const attachmentSchema = z.object({
  id: idSchema,
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  uploadedBy: z.object({ id: idSchema, fullName: z.string() }),
  createdAt: z.string(),
});
export type Attachment = z.infer<typeof attachmentSchema>;
