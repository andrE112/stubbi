import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../../../components/Icon/Icon.tsx';
import styles from './MoreActions.module.scss';

export type MoreAction = {
  label: string;
  onSelect: () => void;
  /** Something that removes or ends, e.g. Delete: shown in red. */
  danger?: boolean;
};

/**
 * The "…" button at the end of the ticket's actions (ADR-011): the actions that are used
 * less often (*Close as…*, *Delete*) wait behind it, so the row shows the usual next steps.
 *
 * Like the account menu it is a disclosure (`aria-expanded`): a button that shows a small
 * panel of ordinary buttons, which Tab reaches in order. Escape or a click elsewhere closes
 * it; choosing an action closes it and then does the action (usually opens its dialog).
 */
export function MoreActions({ actions }: { actions: MoreAction[] }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.container} ref={containerRef}>
      <button
        type="button"
        ref={buttonRef}
        className={styles.button}
        onClick={() => setOpen(!open)}
        aria-label="More actions"
        title="More actions"
        aria-expanded={open}
        aria-controls={panelId}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div id={panelId} className={styles.panel}>
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={action.danger ? `${styles.item} ${styles.danger}` : styles.item}
              onClick={() => {
                setOpen(false);
                // The focus goes back to "…" first: the dialog the action opens returns the
                // focus there when it closes, instead of to this button, which is gone then.
                buttonRef.current?.focus();
                action.onSelect();
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
