// Who may download which file (F-13): the same rule as for the ticket the file is on,
// plus the files of internal notes are only for Support and Admin.
import { prisma } from '../../db.ts';
import { NotFoundError } from '../../lib/errors.ts';
import { storedFilePath } from '../../lib/uploads.ts';
import type { Actor } from '../tickets/ticket-status.ts';
import { canSeeInternal, canView } from '../tickets/tickets.policy.ts';

/**
 * Finds a file for download. Someone who may not see it gets the same 404 as for a file
 * that doesn't exist, so nobody can find out which files exist.
 */
export async function findDownload(actor: Actor, id: number) {
  const attachment = await prisma.attachment.findUnique({
    where: { id },
    include: {
      ticket: { select: { status: true, requesterId: true } },
      comment: { select: { isInternal: true } },
    },
  });

  if (
    !attachment ||
    !canView(attachment.ticket, actor) ||
    (attachment.comment?.isInternal && !canSeeInternal(actor))
  ) {
    throw new NotFoundError('File not found.');
  }

  return {
    path: storedFilePath(attachment.storageKey),
    storageKey: attachment.storageKey,
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
  };
}
