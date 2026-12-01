import { PALETTES, paletteStripes } from '../../theme/palette.ts';
import { usePalette } from '../../theme/usePalette.ts';
import styles from './PaletteChoice.module.scss';

/**
 * The colour theme in the account menu (F-26), under the light/dark choice: seven round
 * swatches on one line, each showing the theme's whole palette as stripes, the chosen one
 * ringed and named underneath (chosen by the author from four designs, 2026-12-01: it keeps
 * the menu short on a small screen).
 *
 * They are radio buttons, because exactly one is chosen: a screen reader says "Colours,
 * Deep Sea, 5 of 7, selected", and the arrow keys move between them. The name is also each
 * swatch's tooltip.
 */
export function PaletteChoice() {
  const { palette, choose } = usePalette();
  const chosen = PALETTES.find((option) => option.id === palette);

  return (
    <fieldset className={styles.choice}>
      <legend className={styles.legend}>Colours</legend>
      <div className={styles.swatches}>
        {PALETTES.map((option) => (
          <label key={option.id} className={styles.option} title={option.name}>
            <input
              type="radio"
              name="palette"
              value={option.id}
              checked={palette === option.id}
              onChange={() => choose(option.id)}
              className={styles.radio}
            />
            {/* Only a picture of the colours: the hidden name below says which theme. */}
            <span
              className={styles.swatch}
              style={{ background: paletteStripes(option.colours) }}
              aria-hidden="true"
            />
            <span className={styles.srOnly}>{option.name}</span>
          </label>
        ))}
      </div>
      {/* For the eye; screen readers hear the name on the chosen radio button. */}
      <p className={styles.chosenName} aria-hidden="true">
        {chosen?.name}
      </p>
    </fieldset>
  );
}
