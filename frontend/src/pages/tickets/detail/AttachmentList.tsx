import { useState } from 'react';
import type { Attachment } from '@stubbi/shared';
import {
  downloadAttachment,
  downloadAttachmentsAsZip,
  downloadErrorMessage,
  ZipDownloadError,
} from '../../../api/attachments.ts';
import { Button } from '../../../components/Button/Button.tsx';
import { formatFileSize } from '../../../tickets/format.ts';
import styles from './AttachmentList.module.scss';
import { UserName } from '../../../components/UserName/UserName.tsx';

type AttachmentListProps = {
  attachments: Attachment[];
  /** The name the "Download all" ZIP file is saved under, e.g. "ticket-24-files.zip". */
  zipName: string;
  /**
   * With a heading, a line separates the files from what is above them (a comment's text)
   * and "Files (3)" introduces them. The ticket's own files already sit under a "Files"
   * section heading, so there it is left out.
   */
  withHeading?: boolean;
};

/**
 * Files on a ticket or a comment. Each file name is a button that downloads the file:
 * a button, not a link, because the download needs the access token (api/attachments.ts).
 * With two or more files, "Download all" saves them together as one ZIP file.
 */
export function AttachmentList({ attachments, zipName, withHeading = false }: AttachmentListProps) {
  const [error, setError] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);
  const several = attachments.length >= 2;

  async function download(attachment: Attachment) {
    setError(null);
    try {
      await downloadAttachment(attachment);
    } catch (problem) {
      // E.g. the API's "Attachment not found.", or no connection at all.
      setError(downloadErrorMessage(problem, attachment));
    }
  }

  async function downloadAll() {
    setError(null);
    setZipping(true);
    try {
      await downloadAttachmentsAsZip(attachments, zipName);
    } catch (problem) {
      // Which file could not be fetched, or else a problem packing them.
      setError(
        problem instanceof ZipDownloadError
          ? problem.message
          : 'The files could not be packed into a ZIP. Please try again.',
      );
    } finally {
      setZipping(false);
    }
  }

  const downloadAllButton = several && (
    <Button
      variant="secondary"
      className={styles.downloadAll}
      onClick={() => void downloadAll()}
      disabled={zipping}
    >
      {zipping ? 'Preparing the ZIP…' : 'Download all'}
    </Button>
  );

  return (
    <div className={withHeading ? styles.withHeading : undefined}>
      {(withHeading || several) && (
        <div className={styles.header}>
          {withHeading && <p className={styles.heading}>{`Files (${attachments.length})`}</p>}
          {downloadAllButton}
        </div>
      )}
      <ul className={styles.list}>
        {attachments.map((attachment) => (
          <li key={attachment.id} className={styles.item}>
            <button
              type="button"
              className={styles.fileName}
              aria-label={`Download ${attachment.fileName}`}
              onClick={() => void download(attachment)}
            >
              {attachment.fileName}
            </button>
            <span className={styles.meta}>
              {formatFileSize(attachment.sizeBytes)}, added by{' '}
              <UserName user={attachment.uploadedBy} />
            </span>
          </li>
        ))}
      </ul>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
