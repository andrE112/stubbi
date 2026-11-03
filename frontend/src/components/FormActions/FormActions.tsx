import type { ReactNode } from 'react';
import styles from './FormActions.module.scss';

/** The row of buttons at the bottom of a form or dialog ("Save", "Cancel"). */
export function FormActions({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}
