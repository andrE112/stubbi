import { Button } from '../Button/Button.tsx';
import styles from './RecoveryCodes.module.scss';

type RecoveryCodesProps = { codes: string[] };

/**
 * The recovery codes, shown once (ADR-010): each logs in once without the phone. They
 * can be saved as a text file; the page never shows them again.
 */
export function RecoveryCodes({ codes }: RecoveryCodesProps) {
  function download() {
    const text = [
      'Stubbi recovery codes',
      'Each code logs you in once, in place of the code from your app.',
      '',
      ...codes,
      '',
    ].join('\r\n');
    // A file made in the browser: a link to it is clicked once, then let go again.
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'stubbi-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={styles.box}>
      <p className={styles.warning}>
        Save these codes now, for example in a password manager or on paper. Each one logs you in
        once if you lose your phone. They are shown only this once.
      </p>
      <ol className={styles.codes} aria-label="Recovery codes">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ol>
      <Button variant="secondary" onClick={download}>
        Save as a text file
      </Button>
    </div>
  );
}
