import { redirect } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { createTicketRequestSchema } from '@stubbi/shared';
import { ApiRequestError } from '../../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../../api/formErrors.ts';
import type { FieldErrors } from '../../../api/formErrors.ts';
import { createTicket, uploadTicketAttachments } from '../../../api/tickets.ts';
import { checkAttachments } from '../../../tickets/attachments.ts';

/** What the "new ticket" action hands back when the ticket was *not* created. */
export type NewTicketActionResult = {
  /** A message for the whole form, e.g. "The category is not available." */
  generalError: string | null;
  /** Messages for single fields, by field name: { title: "The title must be ..." } */
  fieldErrors: FieldErrors;
};

// A dropdown left on "Choose..." sends an empty text. The shared schema's own message for
// that ("expected number, received undefined") means nothing to a person, so it is replaced.
const CHOICE_MESSAGES: Record<string, string> = {
  categoryId: 'Choose a category.',
};

function failure(
  generalError: string | null,
  fieldErrors: FieldErrors = {},
): NewTicketActionResult {
  return { generalError, fieldErrors };
}

function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? '');
}

// A dropdown value as a number; an empty text becomes `undefined` ("not chosen").
function optionalNumber(value: string): number | undefined {
  return value === '' ? undefined : Number(value);
}

/**
 * The action of the "new ticket" page: checks the form with the same schema the API
 * uses, creates the ticket, uploads its files and sends the person to it. A refusal is
 * handed back to the form instead.
 */
export async function newTicketAction({
  request,
}: ActionFunctionArgs): Promise<NewTicketActionResult | Response> {
  const formData = await request.formData();

  const parsed = createTicketRequestSchema.safeParse({
    title: text(formData, 'title'),
    description: text(formData, 'description'),
    categoryId: optionalNumber(text(formData, 'categoryId')),
    priority: text(formData, 'priority'),
    // Only Support and Admin see this dropdown. When it is missing, or left on "Myself",
    // the ticket is created for the person themselves.
    requesterId: formData.has('requesterId')
      ? optionalNumber(text(formData, 'requesterId'))
      : undefined,
  });
  const fieldErrors: FieldErrors = parsed.success
    ? {}
    : toFieldErrors(zodIssuesToDetails(parsed.error.issues));
  for (const [field, message] of Object.entries(CHOICE_MESSAGES)) {
    if (fieldErrors[field]) fieldErrors[field] = message;
  }
  // The optional files, checked before anything is created.
  const files = formData.getAll('files').filter((value) => value instanceof File);
  const fileProblem = checkAttachments(files);
  if (fileProblem) fieldErrors.files = fileProblem;
  if (!parsed.success || Object.keys(fieldErrors).length > 0) {
    return failure(null, fieldErrors);
  }

  let ticketId: number;
  try {
    const ticket = await createTicket(parsed.data);
    ticketId = ticket.id;
  } catch (error) {
    // The API refused (e.g. an inactive category): show its message in the form.
    // Anything else is a real bug or an outage, left to the error page.
    if (error instanceof ApiRequestError) {
      return failure(error.message, toFieldErrors(error.details));
    }
    throw error;
  }

  // The files are uploaded once the ticket exists, since they need its number. If that
  // fails the ticket is still there, so the person goes to it anyway: the extra
  // `?attachmentError=1` in the address makes the ticket page say that the files are
  // missing and can be added there. (A search parameter, because a redirect can't carry
  // any other message to the next page.)
  if (files.length > 0) {
    try {
      await uploadTicketAttachments(ticketId, files);
    } catch {
      return redirect(`/tickets/${ticketId}?attachmentError=1`);
    }
  }
  return redirect(`/tickets/${ticketId}`);
}
