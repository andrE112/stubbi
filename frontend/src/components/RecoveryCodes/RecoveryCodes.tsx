import { saveFile } from '../../api/attachments.ts';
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
    // The same way an attachment is saved (api/attachments.ts): a file made in the browser.
    saveFile(new Blob([text], { type: 'text/plain' }), 'stubbi-recovery-codes.txt');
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
