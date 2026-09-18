import type { ButtonHTMLAttributes } from 'react';
import styles from './Button.module.scss';

type ButtonVariant = 'primary' | 'secondary';

// Extends the native <button> element's own props (onClick, type, disabled,
// ...), so callers can use Button exactly like a <button>, plus `variant`.
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
};

export function Button({ variant = 'primary', className, ...nativeProps }: ButtonProps) {
  const variantClass = variant === 'secondary' ? styles.secondary : styles.primary;
  const classes = [styles.button, variantClass, className].filter(Boolean).join(' ');

  return <button className={classes} {...nativeProps} />;
}
