import { PALETTES } from '../../theme/palette.ts';
import { usePalette } from '../../theme/usePalette.ts';
import styles from './PaletteChoice.module.scss';

// The colour theme in the account menu (F-26), under the light/dark choice. Radio
// buttons, because exactly one is chosen: a screen reader says "Colours, Deep Sea, 5 of
// 7, selected", and the arrow keys move between them. Each shows three of its colours.
export function PaletteChoice() {
  const { palette, choose } = usePalette();

  return (
    <fieldset className={styles.choice}>
      <legend className={styles.legend}>Colours</legend>
      <div className={styles.options}>
        {PALETTES.map((option) => (
          <label key={option.id} className={styles.option}>
            <input
              type="radio"
              name="palette"
              value={option.id}
              checked={palette === option.id}
              onChange={() => choose(option.id)}
              className={styles.radio}
            />
            {/* Only a picture of the colours: the name says which theme it is. */}
            <span className={styles.swatch} aria-hidden="true">
              {option.swatch.map((colour) => (
                <span key={colour} style={{ background: colour }} />
              ))}
            </span>
            {option.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
