import type { SelectHTMLAttributes } from 'react';
import styles from './Select.module.scss';

// Same shape as TextField: the native <select>'s own props (name, value, onChange, ...),
// plus the label text and an optional error message. The <option> elements go in as
// children, exactly like in a plain <select>.
type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  id: string;
  label: string;
  error?: string;
};

export function Select({ id, label, error, className, children, ...selectProps }: SelectProps) {
  const errorId = `${id}-error`;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <select
        id={id}
        className={[styles.select, className].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...selectProps}
      >
        {children}
      </select>
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
