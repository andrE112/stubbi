import type { Theme } from '../../theme/theme.ts';
import { useTheme } from '../../theme/useTheme.ts';
import { Icon } from '../Icon/Icon.tsx';
import type { IconName } from '../Icon/Icon.tsx';
import styles from './ThemeChoice.module.scss';

const CHOICES: { value: Theme; label: string; icon: IconName }[] = [
  { value: 'system', label: 'System', icon: 'monitor' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
];

// The theme in the account menu (F-20, ADR-011): System, Light or Dark, as three radio
// buttons drawn as one segmented control. Radio buttons, because exactly one is chosen:
// a screen reader says "Theme, Light, 2 of 3, selected", and the arrow keys move between
// them, as for any radio group. Unlike the sun/moon button, it can also go back to
// following the computer ("System").
export function ThemeChoice() {
  const { theme, choose } = useTheme();

  return (
    <fieldset className={styles.choice}>
      <legend className={styles.legend}>Theme</legend>
      <div className={styles.options}>
        {CHOICES.map((choice) => (
          <label key={choice.value} className={styles.option}>
            <input
              type="radio"
              name="theme"
              value={choice.value}
              checked={theme === choice.value}
              onChange={() => choose(choice.value)}
              className={styles.radio}
            />
            <Icon name={choice.icon} size="sm" />
            {choice.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
