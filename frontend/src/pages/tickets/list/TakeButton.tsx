import { useFetcher } from 'react-router';
import { Button } from '../../../components/Button/Button.tsx';
import type { ticketsAction } from './ticketsAction.ts';
import styles from './TicketsPage.module.scss';

type TakeButtonProps = { ticketId: number; title: string };

/**
 * "Take it" in a row of my teams' queue (F-24): assigns me personally and opens the
 * ticket. If someone was quicker, the row says who instead.
 */
export function TakeButton({ ticketId, title }: TakeButtonProps) {
  const fetcher = useFetcher<typeof ticketsAction>();
  const error = fetcher.data?.error;
  return (
    <fetcher.Form method="post" className={styles.take}>
      <input type="hidden" name="intent" value="take" />
      <input type="hidden" name="id" value={ticketId} />
      <Button
        type="submit"
        variant="secondary"
        // The name starts with the visible text "Take it" (WCAG 2.5.3), so someone using
        // voice control can say "click Take it"; the ticket tells the rows apart.
        aria-label={`Take it: #${ticketId} ${title}`}
        disabled={fetcher.state !== 'idle'}
      >
        {fetcher.state !== 'idle' ? 'Taking…' : 'Take it'}
      </Button>
      {error && (
        <span role="alert" className={styles.takeError}>
          {error}
        </span>
      )}
    </fetcher.Form>
  );
}
