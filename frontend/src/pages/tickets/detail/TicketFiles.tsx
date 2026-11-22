import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useFetcher } from 'react-router';
import { useFocusFirstError } from '../../../forms/useFocusFirstError.ts';
import type { Attachment } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { FileInput } from '../../../components/FileInput/FileInput.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { AttachmentList } from './AttachmentList.tsx';
import type { ticketAction } from './ticketAction.ts';
import styles from './TicketFiles.module.scss';

type TicketFilesProps = {
  /** The ticket's number, for the name of the "Download all" ZIP file. */
  ticketId: number;
  /** The files on the ticket itself (not those of comments). */
  attachments: Attachment[];
  /** actions.canAttachToTicket: shows the upload form. */
  canAttach: boolean;
};

/** The files that belong to the ticket itself, and a form to add more when allowed. */
export function TicketFiles({ ticketId, attachments, canAttach }: TicketFilesProps) {
  const fetcher = useFetcher<typeof ticketAction>();
  const result = fetcher.data;
  const saving = fetcher.state !== 'idle';
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);
  const [files, setFiles] = useState<File[]>([]);

  // After an upload the picker is emptied: the files now show in the list above it.
  // The same two steps as in CommentForm.tsx: React state while rendering, the real
  // <input type="file"> (which shows "3 files" by itself) in an effect.
  const [seenResult, setSeenResult] = useState(result);
  if (result !== seenResult) {
    setSeenResult(result);
    if (result?.ok) setFiles([]);
  }
  useEffect(() => {
    if (result?.ok) formRef.current?.reset();
  }, [result]);

  // The same way of sending files as in CommentForm.tsx.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    for (const file of files) formData.append('files', file);
    void fetcher.submit(formData, { method: 'post', encType: 'multipart/form-data' });
  }

  return (
    <section aria-labelledby="files-heading">
      <h2 id="files-heading">Files</h2>
      {attachments.length > 0 ? (
        <AttachmentList attachments={attachments} zipName={`ticket-${ticketId}-files.zip`} />
      ) : (
        <p className={styles.empty}>No files yet.</p>
      )}

      {canAttach && (
        <form
          ref={formRef}
          method="post"
          noValidate
          onSubmit={handleSubmit}
          aria-label="Add files to the ticket"
          className={styles.form}
        >
          <input type="hidden" name="intent" value="attach" />
          {result?.generalError && <FormError>{result.generalError}</FormError>}
          <FileInput
            id="ticket-files"
            label="Add files"
            files={files}
            onChange={setFiles}
            error={result?.fieldErrors.files}
          />
          <div className={styles.buttons}>
            <Button type="submit" variant="secondary" disabled={saving}>
              {saving ? 'Uploading…' : 'Upload'}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
