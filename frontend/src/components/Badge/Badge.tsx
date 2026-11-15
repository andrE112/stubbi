import type { ReactNode } from 'react';
import styles from './Badge.module.scss';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'strong';

type BadgeProps = {
  tone?: BadgeTone;
  /** A tooltip with more detail, e.g. which deadline was missed. */
  title?: string;
  children: ReactNode;
};

const toneClass: Record<BadgeTone, string> = {
  neutral: styles.neutral,
  success: styles.success,
  warning: styles.warning,
  danger: styles.danger,
  info: styles.info,
  strong: styles.strong,
};

export function Badge({ tone = 'neutral', title, children }: BadgeProps) {
  return (
    <span className={`${styles.badge} ${toneClass[tone]}`} title={title}>
      {children}
    </span>
  );
}
