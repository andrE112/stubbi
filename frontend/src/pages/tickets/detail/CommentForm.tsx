import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useFetcher } from 'react-router';
import { useFocusFirstError } from '../../../forms/useFocusFirstError.ts';
import { Button } from '../../../components/Button/Button.tsx';
import { FileInput, addFiles } from '../../../components/FileInput/FileInput.tsx';
import { FormActions } from '../../../components/FormActions/FormActions.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { MarkdownEditor } from '../../../components/MarkdownEditor/MarkdownEditor.tsx';
import type { MentionCandidate } from '../../../components/MarkdownEditor/mentions.ts';
import type { ticketAction } from './ticketAction.ts';
import styles from './CommentForm.module.scss';

type CommentFormProps = {
  /** May write a comment the requester sees (actions.canComment). */
  canComment: boolean;
  /** May write an internal note (actions.canAddInternalNote): Support and Admin. */
  canAddInternalNote: boolean;
  /** The requester answering a "Waiting on requester" ticket: their reply reopens it. */
  replyReopens: boolean;
  /** Who can be @-mentioned in a comment (tickets/mentionCandidates.ts). */
  mentionCandidates: MentionCandidate[];
  /** Who can be @-mentioned in an internal note: the same, without the requester. */
  internalMentionCandidates: MentionCandidate[];
};

/**
 * Writes a comment, or for Support and Admin an internal note, with up to five files.
 * Like the dialogs it posts to the page's action (ticketAction.ts, intent "comment"),
 * which sends it to the API; afterwards the page loads again and the comment appears.
 */
export function CommentForm({
  canComment,
  canAddInternalNote,
  replyReopens,
  mentionCandidates,
  internalMentionCandidates,
}: CommentFormProps) {
  const fetcher = useFetcher<typeof ticketAction>();
  const result = fetcher.data;
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);
  const saving = fetcher.state !== 'idle';
  // The file picker's <input>, so the editor's paperclip button can open its dialog.
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  // A new number gives the editor a new `key`, and React builds a fresh, empty editor.
  const [editorKey, setEditorKey] = useState(0);
  // Somebody who may only write internal notes never gets to choose.
  const [internalChecked, setInternalChecked] = useState(false);
  const isInternal = canComment ? internalChecked : true;
  // The requester can't read an internal note, so mentioning them there makes no sense.
  const candidates = isInternal ? internalMentionCandidates : mentionCandidates;

  // After a successful comment the form starts over, ready for the next one.
  // The text, the files and the checkbox are React state. They are set back while
  // rendering, as soon as a new answer from the action shows up (the "adjust state while
  // rendering" pattern, as in auth/AuthContext.tsx).
  const [seenResult, setSeenResult] = useState(result);
  if (result !== seenResult) {
    setSeenResult(result);
    if (result?.ok) {
      setFiles([]);
      setInternalChecked(false);
      setEditorKey((key) => key + 1);
    }
  }

  // The browser could send the form by itself, but not with the files: they live in
  // React state (see FileInput). So the form is read here, the files are added, and
  // fetcher.submit() sends it all. `multipart/form-data` is the format that can carry
  // files; without it React Router would send only the files' names.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    for (const file of files) formData.append('files', file);
    void fetcher.submit(formData, { method: 'post', encType: 'multipart/form-data' });
  }

  const heading = canComment ? 'Add a comment' : 'Add an internal note';

  return (
    <section aria-labelledby="comment-heading">
      <h2 id="comment-heading">{heading}</h2>
      <form
        ref={formRef}
        method="post"
        noValidate
        onSubmit={handleSubmit}
        aria-labelledby="comment-heading"
        className={isInternal ? `${styles.form} ${styles.internal}` : styles.form}
      >
        <input type="hidden" name="intent" value="comment" />
        {!canComment && <input type="hidden" name="isInternal" value="true" />}

        {replyReopens && (
          <p className={styles.hint}>
            Support is waiting for your answer. Your comment moves the ticket back to In progress.
          </p>
        )}

        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <MarkdownEditor
          key={editorKey}
          id="comment-body"
          name="body"
          label="Comment"
          error={result?.fieldErrors.body}
          onFilesDropped={(dropped) => setFiles((chosen) => addFiles(chosen, dropped))}
          onAttachClick={() => fileInputRef.current?.click()}
          mentionCandidates={candidates}
          files={files}
          // Support and Admin can link a help article; in a public reply only one the
          // requester may read (F-19).
          articleLinks={canAddInternalNote ? { publicOnly: !isInternal } : undefined}
        />

        {canComment && canAddInternalNote && (
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              name="isInternal"
              value="true"
              checked={internalChecked}
              onChange={(event) => setInternalChecked(event.currentTarget.checked)}
            />
            Internal note — only Support and Admin can see it
          </label>
        )}

        <FileInput
          id="comment-files"
          label="Files (optional)"
          files={files}
          onChange={setFiles}
          error={result?.fieldErrors.files}
          inputRef={fileInputRef}
        />

        <FormActions>
          <Button type="submit" disabled={saving}>
            {saving ? 'Sending…' : isInternal ? 'Add internal note' : 'Add comment'}
          </Button>
        </FormActions>
      </form>
    </section>
  );
}
