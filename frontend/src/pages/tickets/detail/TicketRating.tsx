import { useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import { useFocusFirstError } from '../../../forms/useFocusFirstError.ts';
import { RATING_COMMENT_MAX_LENGTH } from '@stubbi/shared';
import type { TicketDetail } from '@stubbi/shared';
import { Button } from '../../../components/Button/Button.tsx';
import { FormActions } from '../../../components/FormActions/FormActions.tsx';
import { FormError } from '../../../components/FormError/FormError.tsx';
import { Stars } from '../../../components/Stars/Stars.tsx';
import { TextArea } from '../../../components/TextArea/TextArea.tsx';
import { formatDateTime } from '../../../tickets/format.ts';
import type { ticketAction } from './ticketAction.ts';
import styles from './TicketRating.module.scss';

type TicketRatingProps = {
  ticket: TicketDetail;
  /** The person looking at the page: the requester reads "Your rating". */
  currentUserId: number;
};

const STAR_LABELS = ['Very unhappy', 'Unhappy', 'Okay', 'Happy', 'Very happy'];

/**
 * The satisfaction rating (F-23). The requester rates a solved ticket once, with 1 to 5
 * stars and an optional comment; afterwards everyone who can see the ticket sees the
 * rating here. Nothing shows while there is neither a rating nor the right to give one.
 */
export function TicketRating({ ticket, currentUserId }: TicketRatingProps) {
  if (ticket.rating) {
    const own = ticket.requester.id === currentUserId;
    return (
      <section className={styles.box} aria-labelledby="rating-heading">
        <h2 id="rating-heading" className={styles.heading}>
          {own ? 'Your rating' : 'Satisfaction'}
        </h2>
        <p className={styles.given}>
          <Stars value={ticket.rating.rating} />
          <span>
            {`${ticket.rating.rating} of 5`}
            {own ? '' : ` from ${ticket.requester.fullName}`}
            {`, ${formatDateTime(ticket.rating.ratedAt)}`}
          </span>
        </p>
        {ticket.rating.comment && (
          <blockquote className={styles.comment}>{ticket.rating.comment}</blockquote>
        )}
      </section>
    );
  }
  if (!ticket.actions.canRate) return null;
  return <RatingForm />;
}

/** The five stars as radio buttons, an optional comment and Send. */
function RatingForm() {
  const fetcher = useFetcher<typeof ticketAction>();
  const result = fetcher.data;
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstError(formRef, result?.fieldErrors);
  const saving = fetcher.state !== 'idle';
  // The star under the pointer, so the stars up to it light up before the click.
  const [hovered, setHovered] = useState(0);
  const [chosen, setChosen] = useState(0);
  const shown = hovered || chosen;
  const ratingError = result?.fieldErrors.rating;

  return (
    <section className={styles.box} aria-labelledby="rating-heading">
      <h2 id="rating-heading" className={styles.heading}>
        How happy are you with the solution?
      </h2>
      <fetcher.Form method="post" ref={formRef} noValidate>
        <input type="hidden" name="intent" value="rate" />
        {result?.generalError && <FormError>{result.generalError}</FormError>}

        {/* Radio buttons: the arrow keys move between the stars, and a screen reader hears
            "Happy, 4 of 5 stars". The circles are hidden; the stars are their labels. */}
        <fieldset
          className={styles.fieldset}
          aria-describedby={ratingError ? 'rating-error' : undefined}
        >
          <legend className={styles.legend}>Stars</legend>
          <div className={styles.starRow} onPointerLeave={() => setHovered(0)}>
            {STAR_LABELS.map((label, index) => {
              const value = index + 1;
              return (
                <label
                  key={value}
                  className={value <= shown ? `${styles.star} ${styles.lit}` : styles.star}
                  onPointerEnter={() => setHovered(value)}
                >
                  <input
                    type="radio"
                    name="rating"
                    value={value}
                    checked={chosen === value}
                    onChange={() => setChosen(value)}
                    // Marks the stars as the field with the error, so the focus goes to
                    // them after a send without a rating (useFocusFirstError).
                    aria-invalid={ratingError ? true : undefined}
                    className={styles.radio}
                  />
                  <span aria-hidden="true">★</span>
                  <span className={styles.srOnly}>{`${label}, ${value} of 5 stars`}</span>
                </label>
              );
            })}
            <span className={styles.chosenLabel} aria-hidden="true">
              {shown ? STAR_LABELS[shown - 1] : ''}
            </span>
          </div>
          {ratingError && (
            <p id="rating-error" className={styles.error}>
              {ratingError}
            </p>
          )}
        </fieldset>

        <TextArea
          id="rating-comment"
          name="comment"
          label="Comment (optional)"
          rows={3}
          maxLength={RATING_COMMENT_MAX_LENGTH}
          error={result?.fieldErrors.comment}
        />
        <p className={styles.hint}>You can rate once. The team sees your rating.</p>
        <FormActions>
          <Button type="submit" disabled={saving}>
            {saving ? 'Sending…' : 'Send rating'}
          </Button>
        </FormActions>
      </fetcher.Form>
    </section>
  );
}
