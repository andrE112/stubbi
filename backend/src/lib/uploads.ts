// Receiving, checking, storing and deleting uploaded files (F-13).
//
// Every upload goes through the same steps:
//   1. receiveFiles (middleware) reads the multipart form into memory, with limits on the
//      size and number of files, so nothing touches the disk yet,
//   2. checkUploadedFiles() checks each file's name, type and first bytes,
//   3. storeFiles() writes them to UPLOAD_DIR under random names and then lets the service
//      save the database rows; if that fails, the files are deleted again.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
  ALLOWED_ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_UPLOAD,
  MAX_FILE_NAME_LENGTH,
  allowedExtension,
  type AllowedExtension,
} from '@stubbi/shared';
import { config } from '../config.ts';
import { HttpError, ValidationError } from './errors.ts';
import { logger } from './logger.ts';

// The folder has to exist before the first file is written. `recursive` also creates
// missing parent folders, and does nothing if the folder is already there.
fs.mkdirSync(config.uploadDir, { recursive: true });

/** The form field the files are sent in: `<input type="file" name="files" multiple>`. */
const FILES_FIELD = 'files';
const MAX_MEGABYTES = MAX_ATTACHMENT_BYTES / (1024 * 1024);

// ---------------------------------------------------------------------------
// 1. Receiving the form
// ---------------------------------------------------------------------------

// multer reads "multipart/form-data", the format a browser uses to send a form with
// files. Text fields end up in req.body, files in req.files.
const parseForm = multer({
  // Keep each file in memory (a Buffer) until it is checked.
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_ATTACHMENT_BYTES,
    files: MAX_ATTACHMENTS_PER_UPLOAD,
    // A comment has two text fields (body, isInternal); a few more do no harm.
    fields: 5,
    // Enough for the longest comment (5,000 characters of up to 4 bytes each).
    fieldSize: 20 * 1024,
  },
  // Browsers send file names as UTF-8; without this "Übersicht.pdf" would arrive garbled.
  defParamCharset: 'utf8',
}).array(FILES_FIELD, MAX_ATTACHMENTS_PER_UPLOAD);

function filesProblem(message: string) {
  return new ValidationError('The request contains invalid fields.', [
    { path: FILES_FIELD, message },
  ]);
}

/** Turns multer's errors into the API's error shape (docs/api-conventions.md §4). */
function toUploadError(err: unknown): HttpError {
  if (err instanceof multer.MulterError) {
    switch (err.code) {
      case 'LIMIT_FILE_SIZE':
        return new HttpError(
          413,
          'PAYLOAD_TOO_LARGE',
          `Each file may be at most ${MAX_MEGABYTES} MB.`,
        );
      case 'LIMIT_FILE_COUNT':
        return filesProblem(`At most ${MAX_ATTACHMENTS_PER_UPLOAD} files can be uploaded at once.`);
      case 'LIMIT_UNEXPECTED_FILE':
        // Also reported for files sent in any field other than "files".
        return filesProblem(
          err.field === FILES_FIELD
            ? `At most ${MAX_ATTACHMENTS_PER_UPLOAD} files can be uploaded at once.`
            : `Files must be sent in the "${FILES_FIELD}" field.`,
        );
      case 'LIMIT_FIELD_VALUE':
        return new ValidationError('The request contains invalid fields.', [
          { path: err.field ?? 'body', message: 'This field is too long.' },
        ]);
    }
  }
  // Any other problem (too many fields, a broken or cut-off form, ...) was caused by
  // what the client sent, so it is a 400, not a server error.
  return new ValidationError('The uploaded form could not be read.');
}

/**
 * Middleware: reads a multipart form with up to MAX_ATTACHMENTS_PER_UPLOAD files in the
 * "files" field. It must run after requireAuth, so nobody can upload without logging in.
 */
export function receiveFiles(req: Request, res: Response, next: NextFunction) {
  parseForm(req, res, (err?: unknown) => {
    next(err === undefined ? undefined : toUploadError(err));
  });
}

// ---------------------------------------------------------------------------
// 2. Checking the files
// ---------------------------------------------------------------------------

/** A file that passed every check, with the name and type the server decided on. */
export type CheckedFile = { fileName: string; mimeType: string; content: Buffer };

/** True when the bytes at `offset` are exactly `expected` (numbers, or text such as "GIF8"). */
function bytesAt(content: Buffer, expected: number[] | string, offset = 0): boolean {
  const bytes =
    typeof expected === 'string' ? Buffer.from(expected, 'latin1') : Buffer.from(expected);
  return content.subarray(offset, offset + bytes.length).equals(bytes);
}

// Most file formats start with a fixed "signature". Checking it catches a file that was
// simply renamed, e.g. a program called "photo.png". (It doesn't prove the whole file is
// valid, but the server never opens the files, it only stores and sends them back.)
const isJpeg = (content: Buffer) => bytesAt(content, [0xff, 0xd8, 0xff]);
// .docx, .xlsx and .pptx are zip files inside. "PK\x05\x06" is an empty zip.
const isZip = (content: Buffer) => bytesAt(content, 'PK\x03\x04') || bytesAt(content, 'PK\x05\x06');
// The older .doc, .xls and .ppt formats share one signature.
const isOldOffice = (content: Buffer) =>
  bytesAt(content, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
// Text has no signature; a NUL byte near the start means it is really a binary file.
const isText = (content: Buffer) => !content.subarray(0, 8 * 1024).includes(0);

// `Record<AllowedExtension, ...>` makes TypeScript complain if an allowed type has no check.
const CONTENT_CHECKS: Record<AllowedExtension, (content: Buffer) => boolean> = {
  png: (content) => bytesAt(content, [0x89, 0x50, 0x4e, 0x47]),
  jpg: isJpeg,
  jpeg: isJpeg,
  gif: (content) => bytesAt(content, 'GIF8'),
  webp: (content) => bytesAt(content, 'RIFF') && bytesAt(content, 'WEBP', 8),
  pdf: (content) => bytesAt(content, '%PDF-'),
  txt: isText,
  log: isText,
  csv: isText,
  doc: isOldOffice,
  xls: isOldOffice,
  ppt: isOldOffice,
  docx: isZip,
  xlsx: isZip,
  pptx: isZip,
  zip: isZip,
};

/**
 * The name a file is shown and downloaded with: only the last part of a path ("C:\temp\a.png"
 * and "../a.png" both become "a.png"), without invisible control characters. That includes
 * the characters that flip the reading direction, which could make "piz.pdf" look like a PDF.
 */
export function cleanFileName(name: string): string {
  const baseName = name.split(/[/\\]/).pop() ?? '';
  return baseName.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').trim();
}

/** A long name shortened for an error message. */
function shortName(fileName: string) {
  return fileName.length > 40 ? `${fileName.slice(0, 40)}…` : fileName;
}

/** What is wrong with one file, or null if nothing is. */
function fileProblem(fileName: string, content: Buffer): string | null {
  if (fileName === '') return 'A file has no name.';
  if (fileName.length > MAX_FILE_NAME_LENGTH) {
    return `The name of "${shortName(fileName)}" is too long (at most ${MAX_FILE_NAME_LENGTH} characters).`;
  }
  const extension = allowedExtension(fileName);
  if (!extension) return `"${shortName(fileName)}" is not one of the allowed file types.`;
  if (content.length === 0) return `"${shortName(fileName)}" is empty.`;
  if (!CONTENT_CHECKS[extension](content)) {
    return `"${shortName(fileName)}" is not really a .${extension} file.`;
  }
  return null;
}

/**
 * Checks every file multer received. Refuses the whole request with 400 (one `details`
 * entry per bad file) if any file is not allowed. The file type is decided here, from the
 * extension; what the browser claimed (file.mimetype) is never used.
 */
export function checkUploadedFiles(req: Request): CheckedFile[] {
  // req.files is missing when the request wasn't a multipart form, or had no files.
  const files = Array.isArray(req.files) ? req.files : [];

  const checked: CheckedFile[] = [];
  const problems: { path: string; message: string }[] = [];
  for (const file of files) {
    const fileName = cleanFileName(file.originalname);
    const problem = fileProblem(fileName, file.buffer);
    if (problem) {
      problems.push({ path: FILES_FIELD, message: problem });
    } else {
      const extension = allowedExtension(fileName)!;
      checked.push({
        fileName,
        mimeType: ALLOWED_ATTACHMENT_TYPES[extension],
        content: file.buffer,
      });
    }
  }

  if (problems.length > 0) {
    throw new ValidationError('The request contains invalid fields.', problems);
  }
  return checked;
}

// ---------------------------------------------------------------------------
// 3. Storing and deleting files
// ---------------------------------------------------------------------------

/** A file written to disk, ready to be saved as an Attachment row. */
export type StoredFile = {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
};

/** Where a stored file lives. The key is always a random UUID the server made up. */
export function storedFilePath(storageKey: string): string {
  return path.join(config.uploadDir, storageKey);
}

/**
 * Writes the files to disk under random names, then runs `saveRows` (the database
 * transaction that creates their Attachment rows). If `saveRows` fails, the files are
 * deleted again, so no file is ever left behind without its row.
 *
 * `<T>` is a "type parameter": whatever `saveRows` returns, storeFiles returns too.
 */
export async function storeFiles<T>(
  files: CheckedFile[],
  saveRows: (stored: StoredFile[]) => Promise<T>,
): Promise<T> {
  const stored: StoredFile[] = [];
  const written: string[] = [];
  try {
    for (const file of files) {
      const storageKey = randomUUID();
      // Remember the key before writing, so even a half-written file gets cleaned up.
      written.push(storageKey);
      // The flag 'wx' creates a new file and fails if one already exists: never overwrite.
      await fs.promises.writeFile(storedFilePath(storageKey), file.content, { flag: 'wx' });
      stored.push({
        fileName: file.fileName,
        mimeType: file.mimeType,
        sizeBytes: file.content.length,
        storageKey,
      });
    }
    return await saveRows(stored);
  } catch (err) {
    await deleteStoredFiles(written);
    throw err;
  }
}

/**
 * Deletes stored files, e.g. after their ticket was deleted. Never throws: a file that is
 * already gone is fine, any other problem is logged (the database is what counts).
 */
export async function deleteStoredFiles(storageKeys: string[]): Promise<void> {
  for (const storageKey of storageKeys) {
    try {
      await fs.promises.unlink(storedFilePath(storageKey));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        logger.error('failed to delete an uploaded file', {
          storageKey,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
}
