import { useFetcher } from 'react-router';
import { Button } from '../../../components/Button/Button.tsx';
import type { ticketAction } from './ticketAction.ts';

/**
 * "Take it" on the ticket page (F-24): assigns me personally while no one is assigned,
 * typically to a ticket waiting in a team's queue. The team stays on the ticket. The
 * page shows the API's message if someone was quicker.
 */
export function TakeTicketButton() {
  const fetcher = useFetcher<typeof ticketAction>();
  const error = fetcher.data?.generalError;
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="take" />
      <Button type="submit" disabled={fetcher.state !== 'idle'}>
        {fetcher.state !== 'idle' ? 'Taking…' : 'Take it'}
      </Button>
      {error && <span role="alert">{` ${error}`}</span>}
    </fetcher.Form>
  );
}
