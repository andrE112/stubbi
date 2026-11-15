import { redirect } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { ApiRequestError } from '../../../api/client.ts';
import { takeTicket } from '../../../api/tickets.ts';

/** What a failed "Take it" hands back to its row. */
export type TicketsActionResult = { error: string };

/**
 * The action of the ticket list. Its only form is "Take it" in my teams' queue (F-24):
 * the ticket is assigned to me, and its page opens so I can start on it. If it can't be
 * taken (someone was quicker, it was closed), the row shows the API's message.
 */
export async function ticketsAction({
  request,
}: ActionFunctionArgs): Promise<TicketsActionResult | Response> {
  const formData = await request.formData();
  const id = Number(formData.get('id'));
  if (formData.get('intent') !== 'take' || !Number.isInteger(id) || id < 1) {
    return { error: 'This action is not known.' };
  }
  try {
    await takeTicket(id);
  } catch (error) {
    if (error instanceof ApiRequestError) return { error: error.message };
    throw error;
  }
  return redirect(`/tickets/${id}`);
}
