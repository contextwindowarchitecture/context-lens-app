import styles from "./controls.module.css";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";

/** Recorded or Live. Live is locked in this version: it can be focused and explains why. */
export function ModeToggle({ compact = false }: { compact?: boolean }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would add a legend the design does not have
    <div className={cx(styles.mode, compact && styles.compact)} role="group" aria-label="Mode">
      <button type="button" className={styles.segment} aria-pressed={true}>
        Recorded
      </button>
      <Tooltip text="Start the local server to enable">
        <button type="button" className={styles.segment} aria-pressed={false} aria-disabled="true">
          <Icon name="lock" size="md" />
          Live
        </button>
      </Tooltip>
    </div>
  );
}
