import type { ReactNode } from 'react';
import styles from './FormError.module.scss';

type FormErrorProps = { children: ReactNode };

/** A summary box for a form-wide error (not tied to one field), e.g. "Email or
 * password is incorrect." role="alert" makes screen readers announce it as soon as
 * it appears, without the user having to find it. */
export function FormError({ children }: FormErrorProps) {
  return (
    <p className={styles.error} role="alert">
      {children}
    </p>
  );
}
