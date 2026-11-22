import { useRef } from 'react';
import { Link, redirect, useActionData, useLoaderData, useNavigation, Form } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { createArticleRequestSchema } from '@stubbi/shared';
import type { Article, Category } from '@stubbi/shared';
import { articlePath, createArticle, getArticle, updateArticle } from '../../api/articles.ts';
import { listCategories } from '../../api/categories.ts';
import { ApiRequestError } from '../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../api/formErrors.ts';
import type { FieldErrors } from '../../api/formErrors.ts';
import { requireRole, requireUser } from '../../auth/guards.ts';
import { useFocusFirstError } from '../../forms/useFocusFirstError.ts';
import { Button } from '../../components/Button/Button.tsx';
import { FormActions } from '../../components/FormActions/FormActions.tsx';
import { FormError } from '../../components/FormError/FormError.tsx';
import { MarkdownEditor } from '../../components/MarkdownEditor/MarkdownEditor.tsx';
import { Select } from '../../components/Select/Select.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import styles from './ArticleEditPage.module.scss';

type ArticleEditData = {
  /** The article being changed; null when a new one is written. */
  article: Article | null;
  categories: Category[];
};

// Writing and editing articles is for Support and Admin (F-19): requireRole sends
// requesters to the "forbidden" page, and the API checks the role again.
// One page for both: /help/new and /help/:id/edit.
export async function articleEditLoader({
  request,
  params,
}: LoaderFunctionArgs): Promise<ArticleEditData> {
  const user = await requireUser(request);
  requireRole(user, ['SUPPORT', 'ADMIN']);
  const id = params.id === undefined ? null : Number(params.id);
  if (id !== null && (!Number.isInteger(id) || id <= 0)) {
    throw new Response('Not Found', { status: 404, statusText: 'Not Found' });
  }
  const [article, categories] = await Promise.all([
    id === null ? null : getArticle(id),
    listCategories(),
  ]);
  // An article in a category that was deactivated since keeps it: list it too, so the
  // select can show it instead of silently picking another one.
  if (article && !categories.some((category) => category.id === article.category.id)) {
    categories.push({ ...article.category, isActive: false, team: null });
  }
  return { article, categories };
}

export type ArticleEditResult = { generalError: string | null; fieldErrors: FieldErrors };

/** Saves the article, then shows it. Mistakes come back to the form, next to their field. */
export async function articleEditAction({ request, params }: ActionFunctionArgs) {
  const formData = await request.formData();
  const parsed = createArticleRequestSchema.safeParse({
    title: formData.get('title'),
    body: formData.get('body'),
    categoryId: Number(formData.get('categoryId')) || undefined,
    // A ticked checkbox sends "on"; an unticked one sends nothing at all.
    isPublished: formData.get('isPublished') === 'on',
    isInternal: formData.get('isInternal') === 'on',
  });
  if (!parsed.success) {
    const fieldErrors = toFieldErrors(zodIssuesToDetails(parsed.error.issues));
    if (!formData.get('categoryId')) fieldErrors.categoryId = 'Choose a category.';
    return { generalError: null, fieldErrors } satisfies ArticleEditResult;
  }

  try {
    const saved =
      params.id === undefined
        ? await createArticle(parsed.data)
        : await updateArticle(Number(params.id), parsed.data);
    return redirect(articlePath(saved.id));
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return {
        generalError: error.message,
        fieldErrors: toFieldErrors(error.details),
      } satisfies ArticleEditResult;
    }
    throw error;
  }
}

/** The form for a new article or changes to one (F-19). */
export function ArticleEditPage() {
  const { article, categories } = useLoaderData<typeof articleEditLoader>();
  const result = useActionData<typeof articleEditAction>();
  const saving = useNavigation().state !== 'idle';
  const errors = result?.fieldErrors ?? {};
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);

  return (
    <div className={styles.page}>
      <h1>{article ? 'Edit article' : 'Write an article'}</h1>

      <Form method="post" ref={formRef} noValidate className={styles.form}>
        {result?.generalError && <FormError>{result.generalError}</FormError>}

        <TextField
          id="article-title"
          name="title"
          label="Title"
          autoComplete="off"
          placeholder="E.g. How to reset your VPN token"
          defaultValue={article?.title}
          error={errors.title}
        />
        <Select
          id="article-category"
          name="categoryId"
          label="Category"
          defaultValue={article ? String(article.category.id) : ''}
          error={errors.categoryId}
        >
          <option value="">Choose a category…</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.isActive ? category.name : `${category.name} (inactive)`}
            </option>
          ))}
        </Select>
        <MarkdownEditor
          id="article-body"
          name="body"
          label="Text"
          rows={16}
          placeholder="The steps, in plain words. Headings, lists and links are welcome."
          defaultValue={article?.body}
          error={errors.body}
        />

        <fieldset className={styles.options}>
          <legend>Who can read it</legend>
          <label className={styles.checkbox}>
            <input type="checkbox" name="isPublished" defaultChecked={article?.isPublished} />
            <span>
              Published
              <span className={styles.hint}>A draft is only visible to Support and Admin.</span>
            </span>
          </label>
          <label className={styles.checkbox}>
            <input type="checkbox" name="isInternal" defaultChecked={article?.isInternal} />
            <span>
              Internal
              <span className={styles.hint}>
                Only Support and Admin can read it, also when published.
              </span>
            </span>
          </label>
        </fieldset>

        <FormActions>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save article'}
          </Button>
          <Link to={article ? articlePath(article.id) : '/help'}>Cancel</Link>
        </FormActions>
      </Form>
    </div>
  );
}
