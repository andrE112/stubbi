import type { ReactNode } from 'react';
import styles from './StatTile.module.scss';

type StatTileProps = {
  /** What the number is, in sentence case: "Active tickets". */
  label: string;
  /** The number (or a short value like "5.5 hours"). */
  value: ReactNode;
  /** A short line under it, e.g. a breakdown or what it is counted from. */
  hint?: ReactNode;
};

/**
 * One headline number with its label, as a small card (profile statistics, F-22). A
 * definition list pairs them for screen readers: "Active tickets: 4".
 */
export function StatTile({ label, value, hint }: StatTileProps) {
  return (
    <dl className={styles.tile}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.value}>{value}</dd>
      {hint && <dd className={styles.hint}>{hint}</dd>}
    </dl>
  );
}
