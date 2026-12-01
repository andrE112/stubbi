import type { ReactNode } from 'react';
import { Badge } from '../Badge/Badge.tsx';
import { Icon } from '../Icon/Icon.tsx';
import type { IconName } from '../Icon/Icon.tsx';
import styles from './StatTile.module.scss';

type StatTileProps = {
  /** What the number is, in sentence case: "Active tickets". */
  label: string;
  /** The number (or a short value like "5.5 hours"). */
  value: ReactNode;
  /** A short line under it, e.g. a breakdown or what it is counted from. */
  hint?: ReactNode;
  /** A small picture in the corner (ADR-011), e.g. `tickets`. */
  icon?: IconName;
  /**
   * When the number asks for attention: a small coloured label in the corner ("Overdue")
   * and the icon in the same colour. The tile itself stays white, so it informs without
   * looking like an error.
   */
  attention?: { label: string; tone: 'warning' | 'danger' };
};

/**
 * One headline number with its label, as a small card (dashboards, profile statistics). A
 * definition list pairs them for screen readers: "Active tickets: 4".
 */
export function StatTile({ label, value, hint, icon, attention }: StatTileProps) {
  const iconTone = attention ? styles[attention.tone] : '';
  return (
    <div className={styles.tile}>
      {(icon || attention) && (
        <div className={styles.top}>
          {icon && (
            <span className={`${styles.icon} ${iconTone}`}>
              <Icon name={icon} />
            </span>
          )}
          {attention && <Badge tone={attention.tone}>{attention.label}</Badge>}
        </div>
      )}
      <dl className={styles.numbers}>
        <dt className={styles.label}>{label}</dt>
        <dd className={styles.value}>{value}</dd>
        {hint && <dd className={styles.hint}>{hint}</dd>}
      </dl>
    </div>
  );
}
