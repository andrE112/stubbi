import { useTheme } from '../../theme/useTheme.ts';
import { Icon } from '../Icon/Icon.tsx';
import styles from './ThemeSwitch.module.scss';

// The sun/moon button in the header before login (F-20); once logged in, the account menu
// offers the theme instead (ThemeChoice). It shows what a click switches to: a moon in the
// light theme, a sun in the dark one. Until it is first clicked, the page follows the
// computer's light/dark setting; after that, the choice is remembered in this browser
// (theme/theme.ts). public/theme-init.js already applied a saved choice before the page
// was drawn, so this only reads it.
export function ThemeSwitch() {
  const { shown, choose } = useTheme();
  const label = shown === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    // The label names what a click does, for screen readers and as a tooltip.
    <button
      type="button"
      className={styles.button}
      onClick={() => choose(shown === 'dark' ? 'light' : 'dark')}
      aria-label={label}
      title={label}
    >
      <Icon name={shown === 'dark' ? 'sun' : 'moon'} />
    </button>
  );
}
