import styles from './Stars.module.scss';

type StarsProps = {
  /** From 1 to 5; an average like 3.6 shows as 4 filled stars. */
  value: number;
};

/**
 * A rating shown as five stars (F-23), e.g. ★★★★☆. Screen readers hear "4 of 5 stars"
 * instead of five symbols.
 */
export function Stars({ value }: StarsProps) {
  const filled = Math.round(value);
  return (
    <span className={styles.stars} role="img" aria-label={`${value} of 5 stars`}>
      <span className={styles.filled}>{'★'.repeat(filled)}</span>
      <span className={styles.empty}>{'★'.repeat(5 - filled)}</span>
    </span>
  );
}
