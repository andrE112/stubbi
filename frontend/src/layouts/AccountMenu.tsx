import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { PublicUser } from '@stubbi/shared';
import { ROLE_LABELS } from '../auth/roles.ts';
import { Avatar } from '../components/Avatar/Avatar.tsx';
import { Icon } from '../components/Icon/Icon.tsx';
import { PaletteChoice } from '../components/PaletteChoice/PaletteChoice.tsx';
import { ThemeChoice } from '../components/ThemeChoice/ThemeChoice.tsx';
import styles from './AccountMenu.module.scss';

type AccountMenuProps = {
  user: PublicUser;
  onLogout: () => void;
};

/**
 * The account button at the top right (ADR-011): the person's avatar, name and role. It
 * opens a small panel with the profile link, the theme and *Log out*. Like the bell's
 * panel, it closes with Escape (the focus goes back to the button), with a click anywhere
 * else, or when a link in it is followed.
 *
 * It is a "disclosure" (a button that shows and hides a panel, `aria-expanded`), not an
 * ARIA menu: its contents are ordinary links, buttons and radio buttons that Tab reaches
 * in order, which needs no arrow-key handling of our own.
 */
export function AccountMenu({ user, onLogout }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const role = ROLE_LABELS[user.role];

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.container} ref={containerRef}>
      <button
        type="button"
        ref={buttonRef}
        className={styles.button}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={panelId}
        // Read as "Account: Lena Hofer, Support". The visible name hides on a phone, the
        // label stays.
        aria-label={`Account: ${user.fullName}, ${role}`}
      >
        <Avatar name={user.fullName} id={user.id} />
        <span className={styles.who} aria-hidden="true">
          <span className={styles.name}>{user.fullName}</span>
          <span className={styles.role}>{role}</span>
        </span>
        <Icon name="chevronDown" size="sm" />
      </button>

      {open && (
        <div id={panelId} className={styles.panel}>
          <div className={styles.identity}>
            <span className={styles.name}>{user.fullName}</span>
            <span className={styles.email}>{user.email}</span>
          </div>
          <Link to="/profile" className={styles.item} onClick={() => setOpen(false)}>
            <Icon name="profile" />
            Profile
          </Link>
          <div className={styles.section}>
            <ThemeChoice />
            <PaletteChoice />
          </div>
          <button type="button" className={styles.item} onClick={onLogout}>
            <Icon name="logout" />
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
