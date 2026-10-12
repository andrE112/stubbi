import type { InputHTMLAttributes } from 'react';
import styles from './TextField.module.scss';

// Extends the native <input>'s own props (type, name, autoComplete, ...), plus the
// label text and an optional error message, so callers can use TextField mostly like
// a plain <input> with a label attached.
type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  label: string;
  error?: string;
};

export function TextField({ id, label, error, className, ...inputProps }: TextFieldProps) {
  const errorId = `${id}-error`;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        id={id}
        className={[styles.input, className].filter(Boolean).join(' ')}
        // aria-invalid and aria-describedby tell a screen reader this field has a
        // problem and point it to the message explaining it.
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...inputProps}
      />
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
