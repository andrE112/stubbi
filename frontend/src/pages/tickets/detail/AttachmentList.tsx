import { useState } from 'react';
import type { Attachment } from '@stubbi/shared';
import { downloadAttachment } from '../../../api/attachments.ts';
import { ApiRequestError } from '../../../api/client.ts';
import { formatFileSize } from '../../../tickets/format.ts';
import styles from './AttachmentList.module.scss';

/**
 * Files on a ticket or a comment. Each file name is a button that downloads the file:
 * a button, not a link, because the download needs the access token (api/attachments.ts).
 */
export function AttachmentList({ attachments }: { attachments: Attachment[] }) {
  const [error, setError] = useState<string | null>(null);

  async function download(attachment: Attachment) {
    setError(null);
    try {
      await downloadAttachment(attachment);
    } catch (problem) {
      // E.g. the API's "Attachment not found.", or no connection at all.
      setError(
        problem instanceof ApiRequestError
          ? problem.message
          : `"${attachment.fileName}" could not be downloaded. Please try again.`,
      );
    }
  }

  return (
    <div>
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
              {`${formatFileSize(attachment.sizeBytes)}, added by ${attachment.uploadedBy.fullName}`}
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
