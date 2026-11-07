import type { ActionFunctionArgs } from 'react-router';
import {
  addGroupMemberRequestSchema,
  createGroupRequestSchema,
  updateGroupRequestSchema,
} from '@stubbi/shared';
import {
  acceptJoinRequest,
  addGroupMember,
  createGroup,
  declineOrWithdrawJoinRequest,
  removeGroupMember,
  requestToJoin,
  updateGroup,
} from '../../api/groups.ts';
import { ApiRequestError } from '../../api/client.ts';
import { toFieldErrors, zodIssuesToDetails } from '../../api/formErrors.ts';
import type { FieldErrors } from '../../api/formErrors.ts';

/** What the groups page's action hands back to whichever form or button sent the request. */
export type GroupsActionResult = {
  ok: boolean;
  /** A message for the whole form, e.g. "A group with this name already exists." */
  generalError: string | null;
  /** Messages for single fields, by field name: { name: "Enter a group name." } */
  fieldErrors: FieldErrors;
};

function success(): GroupsActionResult {
  // A new object every time, so a form notices a second success in a row as well.
  return { ok: true, generalError: null, fieldErrors: {} };
}

function failure(generalError: string | null, fieldErrors: FieldErrors = {}): GroupsActionResult {
  return { ok: false, generalError, fieldErrors };
}

/**
 * The action of the groups page. A hidden `intent` field says what to do (see
 * usersAction.ts for why one action handles several intents):
 * - 'create' (name), 'rename' (id, name), 'set-active' (id, isActive): admins,
 * - 'add-member' (id, userId), 'remove-member' (id, userId; also used to leave),
 * - 'request-to-join' (id),
 * - 'accept-request' and 'decline-request' (id, requestId; decline also withdraws).
 * The API decides who may do what; the page only shows the buttons its `actions` allow.
 */
export async function groupsAction({ request }: ActionFunctionArgs): Promise<GroupsActionResult> {
  const formData = await request.formData();
  const intent = String(formData.get('intent') ?? '');
  const id = Number(formData.get('id'));
  const name = String(formData.get('name') ?? '');

  try {
    switch (intent) {
      case 'create': {
        const parsed = createGroupRequestSchema.safeParse({ name });
        if (!parsed.success) {
          return failure(null, toFieldErrors(zodIssuesToDetails(parsed.error.issues)));
        }
        await createGroup(parsed.data);
        return success();
      }

      case 'rename': {
        const parsed = updateGroupRequestSchema.safeParse({ name });
        if (!parsed.success) {
          return failure(null, toFieldErrors(zodIssuesToDetails(parsed.error.issues)));
        }
        await updateGroup(id, parsed.data);
        return success();
      }

      case 'set-active': {
        // A deactivated group stays on its tickets, but can't be assigned, mentioned or joined.
        await updateGroup(id, { isActive: formData.get('isActive') === 'true' });
        return success();
      }

      case 'add-member': {
        const parsed = addGroupMemberRequestSchema.safeParse({
          userId: Number(formData.get('userId')),
        });
        if (!parsed.success) return failure('Choose a person to add.');
        await addGroupMember(id, parsed.data);
        return success();
      }

      case 'remove-member': {
        await removeGroupMember(id, Number(formData.get('userId')));
        return success();
      }

      case 'request-to-join': {
        await requestToJoin(id);
        return success();
      }

      case 'accept-request': {
        await acceptJoinRequest(id, Number(formData.get('requestId')));
        return success();
      }

      case 'decline-request': {
        await declineOrWithdrawJoinRequest(id, Number(formData.get('requestId')));
        return success();
      }

      default:
        return failure('This action is not known.');
    }
  } catch (error) {
    // The API refused (a name that is taken, a request answered meanwhile, ...): show its
    // message. Anything else is a real bug or an outage, left to the error page.
    if (error instanceof ApiRequestError) {
      return failure(error.message, toFieldErrors(error.details));
    }
    throw error;
  }
}
