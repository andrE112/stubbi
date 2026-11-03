// GET /api/attachments/:id/download (F-13). Uploads go through the ticket routes
// (/tickets/:id/comments and /tickets/:id/attachments), because files belong to a ticket.
import { Router } from 'express';
import { config } from '../../config.ts';
import { NotFoundError } from '../../lib/errors.ts';
import { logger } from '../../lib/logger.ts';
import { parseIdParam } from '../../lib/params.ts';
import { requireAuth, requirePasswordChanged } from '../../middleware/require-auth.ts';
import * as attachmentsService from './attachments.service.ts';

export const attachmentsRouter = Router();

/**
 * The Content-Disposition header that makes the browser save the file under its name.
 * `filename=` is an ASCII-only stand-in for old browsers; `filename*=` carries the real
 * name, percent-encoded as UTF-8 (RFC 6266), e.g. "Übersicht.pdf" as "%C3%9Cbersicht.pdf".
 */
export function contentDisposition(fileName: string): string {
  const asciiName = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  // encodeURIComponent leaves ' ( ) * as they are, but this header needs them encoded too.
  const encodedName = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`;
}

attachmentsRouter.get(
  '/attachments/:id/download',
  requireAuth,
  requirePasswordChanged,
  async (req, res, next) => {
    const id = parseIdParam(req.params.id, 'File');
    const file = await attachmentsService.findDownload(req.auth!, id);

    // res.sendFile streams the file from disk. The `headers` are only set once the file
    // has been found, so an error answer never goes out with them.
    // `root` matters: without it, sendFile refuses every path that has a folder starting
    // with a dot in it (such as a project inside ".claude") and answers "Not Found". With
    // it, only the stored name below the upload folder is checked: always a random UUID.
    res.sendFile(
      file.storageKey,
      {
        root: config.uploadDir,
        headers: {
          // Always a download, never shown inside the page, with the type the server decided.
          'Content-Disposition': contentDisposition(file.fileName),
          'Content-Type': file.mimeType || 'application/octet-stream',
          // Private files: no shared cache, and not the browser's own either, keeps a copy.
          'Cache-Control': 'private, no-store',
        },
        cacheControl: false,
        lastModified: false,
      },
      (err?: Error) => {
        if (!err || res.headersSent) return;
        // The row exists but the file is gone: something is wrong on the server, so log
        // it; for the user the file simply isn't there.
        // sendFile reports a missing file as an error with status 404 (code ENOENT).
        const missing =
          (err as { status?: number }).status === 404 ||
          (err as NodeJS.ErrnoException).code === 'ENOENT';
        if (missing) {
          logger.error('uploaded file missing on disk', {
            attachmentId: id,
            storageKey: file.storageKey,
          });
          next(new NotFoundError('File not found.'));
          return;
        }
        next(err);
      },
    );
  },
);
