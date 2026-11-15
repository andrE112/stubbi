import type { ActionFunctionArgs } from 'react-router';
import { createCategoryRequestSchema, updateCategoryRequestSchema } from '@stubbi/shared';
import { createCategory, updateCategory } from '../../../api/categories.ts';
import { ApiRequestError } from '../../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../../api/formErrors.ts';
import type { FieldErrors } from '../../../api/formErrors.ts';

/** What the categories page's action hands back to whichever form sent the request. */
export type CategoriesActionResult = {
  ok: boolean;
  /** A message for the whole form, e.g. "A category with this name already exists." */
  generalError: string | null;
  /** Messages for single fields, by field name: { name: "Enter a category name." } */
  fieldErrors: FieldErrors;
};

const success: CategoriesActionResult = { ok: true, generalError: null, fieldErrors: {} };

function failure(
  generalError: string | null,
  fieldErrors: FieldErrors = {},
): CategoriesActionResult {
  return { ok: false, generalError, fieldErrors };
}

/** The team field: a group's id, or '' for "no team" (F-24). */
function teamIdOf(formData: FormData): number | null {
  const value = String(formData.get('teamId') ?? '');
  return value === '' ? null : Number(value);
}

/**
 * The action of the categories page. A hidden `intent` field says what the form
 * wants: 'create', 'edit' (name and team) or 'set-active' (see usersAction.ts for why
 * one action handles several intents).
 */
export async function categoriesAction({
  request,
}: ActionFunctionArgs): Promise<CategoriesActionResult> {
  const formData = await request.formData();
  const intent = String(formData.get('intent') ?? '');
  const id = Number(formData.get('id'));
  const name = String(formData.get('name') ?? '');

  try {
    switch (intent) {
      case 'create': {
        const parsed = createCategoryRequestSchema.safeParse({ name, teamId: teamIdOf(formData) });
        if (!parsed.success) {
          return failure(null, toFieldErrors(zodIssuesToDetails(parsed.error.issues)));
        }
        await createCategory(parsed.data);
        return success;
      }

      case 'edit': {
        const parsed = updateCategoryRequestSchema.safeParse({ name, teamId: teamIdOf(formData) });
        if (!parsed.success) {
          return failure(null, toFieldErrors(zodIssuesToDetails(parsed.error.issues)));
        }
        await updateCategory(id, parsed.data);
        return success;
      }

      case 'set-active': {
        // A deactivated category can't be picked for new tickets, but old tickets keep it.
        await updateCategory(id, { isActive: formData.get('isActive') === 'true' });
        return success;
      }

      default:
        return failure('This action is not known.');
    }
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return failure(error.message, toFieldErrors(error.details));
    }
    throw error;
  }
}
