import { useEffect, useId, useRef } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';
import styles from './Dialog.module.scss';

type DialogProps = {
  /** Whether the dialog is showing. The page that uses it owns this state. */
  open: boolean;
  /** Called when the person asks to close it: the close button or the Escape key. */
  onClose: () => void;
  /** The heading. It also names the dialog for screen readers. */
  title: string;
  children: ReactNode;
};

/**
 * A modal dialog built on the browser's own <dialog> element. A "modal" dialog:
 *  - covers the page with a backdrop and makes everything behind it unreachable,
 *  - keeps the keyboard focus inside while it is open,
 *  - closes on Escape.
 * The browser does all of that once we call showModal(), so we only have to
 * connect it to React: open the element when `open` is true, and tell the page
 * when the person wants it closed.
 */
export function Dialog({ open, onClose, title, children }: DialogProps) {
  // A ref gives us the real DOM element, because showModal() and close() are
  // methods of the element and have no React prop.
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // An effect runs after React has put the element on the page. Whatever it returns
  // runs when `open` changes or the dialog goes away, which is where we close it.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;

    // Remember where the person was, to bring them back after closing.
    const previouslyFocused = document.activeElement;

    dialog.showModal();
    // showModal() already moves the focus into the dialog, onto the first thing that
    // can take it: the close button. In a form, the first field is the better start.
    dialog.querySelector<HTMLElement>('input:not([type="hidden"]), select, textarea')?.focus();

    return () => {
      dialog.close();
      if (previouslyFocused instanceof HTMLElement) {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  // The browser sends "cancel" when Escape is pressed. We stop it from closing the
  // element itself, so the page stays in charge: it hides the dialog by setting
  // `open` to false, which the effect above turns into dialog.close().
  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    onClose();
  }

  // "close" is sent after the element has closed, whatever the reason. Normally the
  // page already knows (see above). The exception is a browser closing the dialog on
  // its own, e.g. Chrome on a second Escape press, which would leave the page believing
  // the dialog is still open. A dialog that is open again by now (React re-runs the
  // effect twice in development) is not a real close, so it is skipped.
  function handleClose() {
    if (!dialogRef.current?.open) {
      onClose();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onClose={handleClose}
    >
      <div className={styles.header}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <button type="button" className={styles.closeButton} aria-label="Close" onClick={onClose}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <div className={styles.body}>{children}</div>
    </dialog>
  );
}
