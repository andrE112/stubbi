import { Button } from '../../../components/Button/Button.tsx';
import styles from './LinkSent.module.scss';

type LinkSentProps = {
  fullName: string;
  email: string;
  /** False when the account was created but the email could not go out. */
  emailSent: boolean;
  onDone: () => void;
};

/**
 * What the admin sees after creating an account or resetting a password (ADR-012): that
 * the person got an email with a link to choose their password. The admin never sees a
 * password. If the email didn't go out, they are told how to send a new link.
 */
export function LinkSent({ fullName, email, emailSent, onDone }: LinkSentProps) {
  return (
    <div className={styles.linkSent}>
      {emailSent ? (
        <p role="status">
          We emailed <strong>{fullName}</strong> at <strong>{email}</strong> a link to choose their
          password. It works once, for 24 hours.
        </p>
      ) : (
        <p role="alert" className={styles.warning}>
          The account for <strong>{fullName}</strong> was created, but the email to{' '}
          <strong>{email}</strong> could not be sent. Open their panel and use{' '}
          <em>Reset password</em> to send a new link.
        </p>
      )}
      <div>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
