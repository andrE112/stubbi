import { redirect } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import {
  changeStatusRequestSchema,
  createCommentRequestSchema,
  rateTicketRequestSchema,
  setAssigneesRequestSchema,
  updateTicketRequestSchema,
} from '@stubbi/shared';
import { ApiRequestError } from '../../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../../api/formErrors.ts';
import type { FieldErrors } from '../../../api/formErrors.ts';
import {
  addComment,
  changeTicketStatus,
  deleteTicket,
  rateTicket,
  setAssignees,
  takeTicket,
  updateTicket,
  uploadTicketAttachments,
} from '../../../api/tickets.ts';
import { checkAttachments } from '../../../tickets/attachments.ts';

/** What the ticket page's action hands back to whichever form sent the request. */
export type TicketActionResult = {
  ok: boolean;
  /** A message for the whole form, e.g. "This status change is not allowed." */
  generalError: string | null;
  /** Messages for single fields, by field name: { comment: "Write a short explanation." } */
  fieldErrors: FieldErrors;
};

const success: TicketActionResult = { ok: true, generalError: null, fieldErrors: {} };

function failure(generalError: string | null, fieldErrors: FieldErrors = {}): TicketActionResult {
  return { ok: false, generalError, fieldErrors };
}

// Problems without a field (the path is '') belong to the whole form, e.g.
// "Change at least one field." Everything else is shown next to its field.
function failureFromDetails(details: ReturnType<typeof zodIssuesToDetails>): TicketActionResult {
  const fieldErrors = toFieldErrors(details);
  const generalError = fieldErrors[''] ?? null;
  delete fieldErrors[''];
  return failure(generalError, fieldErrors);
}

// Reads one text field from the submitted form (a missing field becomes '').
function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? '');
}

// The files sent under the name `files` (a form field can appear several times).
function files(formData: FormData): File[] {
  return formData.getAll('files').filter((value) => value instanceof File);
}

/**
 * The action of the ticket page. Every button and form on that page posts here, and a
 * hidden `intent` field says which one: 'edit', 'status', 'assign', 'take', 'rate',
 * 'delete', 'comment' or 'attach' (files for the ticket itself).
 * (React Router allows only one action per route, hence the switch; usersAction.ts
 * does the same.) The ticket's number comes from the address: /tickets/:id.
 */
export async function ticketAction({
  request,
  params,
}: ActionFunctionArgs): Promise<TicketActionResult | Response> {
  const formData = await request.formData();
  const intent = text(formData, 'intent');
  const id = Number(params.id);

  try {
    switch (intent) {
      case 'edit': {
        // The dialog only sends the fields it shows and the person changed, so only
        // those are part of the update.
        const changes: Record<string, unknown> = {};
        for (const name of ['title', 'description', 'priority']) {
          if (formData.has(name)) changes[name] = text(formData, name);
        }
        if (formData.has('categoryId')) changes.categoryId = Number(text(formData, 'categoryId'));

        const parsed = updateTicketRequestSchema.safeParse(changes);
        if (!parsed.success) return failureFromDetails(zodIssuesToDetails(parsed.error.issues));
        await updateTicket(id, parsed.data);
        return success;
      }

      case 'status': {
        const comment = text(formData, 'comment').trim();
        const closeReason = text(formData, 'closeReason');

        // The dialog says (from the API's `actions`) what this change needs. Checking it
        // here saves a round trip; the API checks it again and has the last word.
        const missing: FieldErrors = {};
        if (formData.get('commentRequired') === 'true' && comment === '') {
          missing.comment = 'Write a short explanation.';
        }
        if (formData.get('closeReasonRequired') === 'true' && closeReason === '') {
          missing.closeReason = 'Choose why the ticket is closed.';
        }
        if (Object.keys(missing).length > 0) return failure(null, missing);

        const parsed = changeStatusRequestSchema.safeParse({
          status: text(formData, 'status'),
          comment: comment || undefined,
          closeReason: closeReason || undefined,
        });
        if (!parsed.success) return failureFromDetails(zodIssuesToDetails(parsed.error.issues));
        await changeTicketStatus(id, parsed.data);
        return success;
      }

      case 'assign': {
        // The complete new lists: one `assigneeId` field per person and one `groupId` field
        // per group, in order (a form field can appear several times). No field at all
        // means "nobody" or "no group".
        const parsed = setAssigneesRequestSchema.safeParse({
          assigneeIds: formData.getAll('assigneeId').map(Number),
          groupIds: formData.getAll('groupId').map(Number),
        });
        if (!parsed.success) return failureFromDetails(zodIssuesToDetails(parsed.error.issues));
        await setAssignees(id, parsed.data);
        return success;
      }

      case 'take': {
        // From a team's queue (F-24): I become the ticket's assignee; the team stays.
        await takeTicket(id);
        return success;
      }

      case 'rate': {
        // No star chosen sends no `rating` field at all.
        const rating = formData.get('rating');
        if (rating === null) return failure(null, { rating: 'Choose from 1 to 5 stars.' });
        const parsed = rateTicketRequestSchema.safeParse({
          rating: Number(rating),
          comment: text(formData, 'comment'),
        });
        if (!parsed.success) return failureFromDetails(zodIssuesToDetails(parsed.error.issues));
        await rateTicket(id, parsed.data);
        return success;
      }

      case 'delete': {
        await deleteTicket(id);
        // The ticket is gone, so its page has nothing left to show: back to the list.
        return redirect('/tickets');
      }

      case 'comment': {
        // An unticked checkbox sends nothing at all, so a missing field means "public".
        const parsed = createCommentRequestSchema.safeParse({
          body: text(formData, 'body'),
          isInternal: formData.get('isInternal') === 'true' ? 'true' : 'false',
        });
        const chosenFiles = files(formData);
        const fileProblem = checkAttachments(chosenFiles);
        if (!parsed.success || fileProblem) {
          const fieldErrors: FieldErrors = parsed.success
            ? {}
            : toFieldErrors(zodIssuesToDetails(parsed.error.issues));
          if (fileProblem) fieldErrors.files = fileProblem;
          return failure(null, fieldErrors);
        }

        // The API expects a form again (multipart/form-data), since it carries files.
        const comment = new FormData();
        comment.append('body', parsed.data.body);
        comment.append('isInternal', String(parsed.data.isInternal));
        for (const file of chosenFiles) comment.append('files', file);
        await addComment(id, comment);
        // A new object every time (not the shared `success`), so the form notices a
        // second success in a row as well, and empties itself again.
        return { ...success };
      }

      case 'attach': {
        const chosenFiles = files(formData);
        const fileProblem =
          chosenFiles.length === 0 ? 'Choose at least one file.' : checkAttachments(chosenFiles);
        if (fileProblem) return failure(null, { files: fileProblem });
        await uploadTicketAttachments(id, chosenFiles);
        return { ...success };
      }

      default:
        return failure('This action is not known.');
    }
  } catch (error) {
    // The API refused (a status change that is not allowed, a missing comment, ...):
    // show its message in the form. Anything else is a real bug or an outage, left to
    // the error page.
    if (error instanceof ApiRequestError) {
      // A file over the size limit is answered with 413 and no field, but the message
      // belongs next to the file picker.
      if (error.code === 'PAYLOAD_TOO_LARGE') return failure(null, { files: error.message });
      return failure(error.message, toFieldErrors(error.details));
    }
    throw error;
  }
}
