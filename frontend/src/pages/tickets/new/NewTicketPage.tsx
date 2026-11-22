import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useActionData, useLoaderData, useNavigation, useSubmit } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { TICKET_PRIORITIES } from '@stubbi/shared';
import type { Category, UserOption } from '@stubbi/shared';
import { listCategories } from '../../../api/categories.ts';
import { listUserOptions } from '../../../api/users.ts';
import { requireUser } from '../../../auth/guards.ts';
import { Button } from '../../../components/Button/Button.tsx';
import { FileInput, addFiles } from '../../../components/FileInput/FileInput.tsx';
import { MarkdownEditor } from '../../../components/MarkdownEditor/MarkdownEditor.tsx';
import { FormActions } from '../../../components/FormActions/FormActions.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Select } from '../../../components/Select/Select.tsx';
import { TextField } from '../../../components/TextField/TextField.tsx';
import { useFocusFirstError } from '../../../forms/useFocusFirstError.ts';
import { PRIORITY_LABELS } from '../../../tickets/labels.ts';
import { ArticleSuggestions } from './ArticleSuggestions.tsx';
import type { newTicketAction } from './newTicketAction.ts';
import styles from './NewTicketPage.module.scss';

type NewTicketLoaderData = {
  categories: Category[];
  /** The people a ticket can be created for. null for requesters: they create their own. */
  requesters: UserOption[] | null;
};

// Every logged-in role may create tickets. Support and Admin also pick who the ticket is
// for, so the loader fetches the requesters for them only (the API refuses everybody else).
export async function newTicketLoader({
  request,
}: LoaderFunctionArgs): Promise<NewTicketLoaderData> {
  const user = await requireUser(request);
  const isStaff = user.role !== 'REQUESTER';

  const [categories, requesters] = await Promise.all([
    listCategories(),
    isStaff ? listUserOptions(['REQUESTER']) : null,
  ]);
  return { categories, requesters };
}

export function NewTicketPage() {
  const { categories, requesters } = useLoaderData<typeof newTicketLoader>();
  // `useActionData` is what the action returned last time. It is undefined until the
  // form has been sent once, and stays undefined after a success (which redirects).
  const result = useActionData<typeof newTicketAction>();
  const navigation = useNavigation();
  const saving = navigation.state !== 'idle';
  const [files, setFiles] = useState<File[]>([]);
  // The title and category typed so far, for the help articles suggested under the title.
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState<number | undefined>(undefined);
  // The file picker's <input>, so the editor's paperclip button can open its dialog.
  const fileInputRef = useRef<HTMLInputElement>(null);
  const submit = useSubmit();
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);

  // The files live in React state (see FileInput), so the form is sent from here with
  // the files added, as multipart/form-data: the format that can carry files.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    for (const file of files) formData.append('files', file);
    void submit(formData, { method: 'post', encType: 'multipart/form-data' });
  }

  return (
    <div className={styles.page}>
      <h1>New ticket</h1>

      {/* `noValidate` turns off the browser's own pop-up messages: the shared schema
          checks the form (the same rules as the API) and the messages show under the
          fields. submit() sends it to this route's action without reloading the page. */}
      <form ref={formRef} method="post" noValidate onSubmit={handleSubmit} className={styles.form}>
        {result?.generalError && <FormError>{result.generalError}</FormError>}

        {requesters && (
          <Select
            id="ticket-requester"
            name="requesterId"
            label="Requester"
            defaultValue=""
            error={result?.fieldErrors.requesterId}
          >
            {/* Staff can also report a problem of their own. */}
            <option value="">Myself</option>
            {requesters.map((requester) => (
              <option key={requester.id} value={requester.id}>
                {requester.fullName}
              </option>
            ))}
          </Select>
        )}

        <TextField
          id="ticket-title"
          name="title"
          label="Title"
          autoComplete="off"
          placeholder="A short summary of the problem"
          error={result?.fieldErrors.title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <ArticleSuggestions title={title} categoryId={categoryId} />
        <MarkdownEditor
          id="ticket-description"
          name="description"
          label="Description"
          rows={8}
          placeholder="What happened? What did you expect?"
          error={result?.fieldErrors.description}
          onFilesDropped={(dropped) => setFiles((chosen) => addFiles(chosen, dropped))}
          onAttachClick={() => fileInputRef.current?.click()}
          files={files}
        />
        <Select
          id="ticket-category"
          name="categoryId"
          label="Category"
          defaultValue=""
          error={result?.fieldErrors.categoryId}
          onChange={(event) => setCategoryId(Number(event.target.value) || undefined)}
        >
          <option value="">Choose a category…</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </Select>
        <Select
          id="ticket-priority"
          name="priority"
          label="Priority"
          defaultValue="MEDIUM"
          error={result?.fieldErrors.priority}
        >
          {TICKET_PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {PRIORITY_LABELS[priority]}
            </option>
          ))}
        </Select>

        <FileInput
          id="ticket-files"
          label="Files (optional)"
          files={files}
          onChange={setFiles}
          error={result?.fieldErrors.files}
          inputRef={fileInputRef}
        />

        <FormActions>
          <Button type="submit" disabled={saving}>
            {saving ? 'Creating…' : 'Create ticket'}
          </Button>
        </FormActions>
      </form>
    </div>
  );
}
