import type { TextareaHTMLAttributes } from 'react';
import styles from './TextArea.module.scss';

// Same shape as TextField, for text that spans several lines: the native <textarea>'s
// own props (name, rows, value, ...), plus the label text and an optional error message.
type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  id: string;
  label: string;
  error?: string;
};

export function TextArea({ id, label, error, className, ...textareaProps }: TextAreaProps) {
  const errorId = `${id}-error`;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <textarea
        id={id}
        rows={5}
        className={[styles.textarea, className].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...textareaProps}
      />
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
