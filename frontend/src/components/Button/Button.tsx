import type { ComponentProps } from 'react';
import styles from './Button.module.scss';

// ADR-011: primary (the main action, filled indigo), secondary (a normal button: white
// with a border) and quiet (no border, for small extra actions such as "Clear filters").
type ButtonVariant = 'primary' | 'secondary' | 'quiet';

// Extends the native <button> element's own props (onClick, type, disabled, and `ref`,
// which React 19 passes on like any other prop), so callers can use Button exactly like a
// <button>, plus `variant`.
type ButtonProps = ComponentProps<'button'> & {
  variant?: ButtonVariant;
};

// `type` defaults to "button" (the HTML default is "submit"), so a Button inside a form
// only submits it when explicitly asked to with type="submit".
export function Button({
  variant = 'primary',
  type = 'button',
  className,
  ...nativeProps
}: ButtonProps) {
  const variantClass = styles[variant];
  const classes = [styles.button, variantClass, className].filter(Boolean).join(' ');

  return <button type={type} className={classes} {...nativeProps} />;
}
