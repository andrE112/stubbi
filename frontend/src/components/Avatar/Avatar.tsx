import styles from './Avatar.module.scss';

// A round badge with a person's initials (ADR-011), e.g. "LH" for Lena Hofer. Stubbi has
// no profile pictures; the initials and a colour are enough to tell people apart at a
// glance. The colour comes from the person's id, so someone always has the same one.
//
// It is decoration: the name is always written next to it (or in the button's label), so
// it is hidden from screen readers.

/** Up to two letters: the first letters of the first and the last word of the name. */
export function initials(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0]!.charAt(0);
  const last = words.length > 1 ? words.at(-1)!.charAt(0) : '';
  return (first + last).toUpperCase();
}

// Five colour pairs (tint and text), defined in Avatar.module.scss for both themes.
const COLOURS = [styles.c0, styles.c1, styles.c2, styles.c3, styles.c4];

type AvatarProps = {
  /** Whose initials to show. */
  name: string;
  /** Picks the colour; the same id always gets the same colour. */
  id: number;
  /** 'sm' 22 px (in lists), 'md' 32 px (default). */
  size?: 'sm' | 'md';
};

export function Avatar({ name, id, size = 'md' }: AvatarProps) {
  const colour = COLOURS[Math.abs(id) % COLOURS.length];
  return (
    <span
      className={`${styles.avatar} ${size === 'sm' ? styles.sm : ''} ${colour}`}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
