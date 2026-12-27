import { type DiffLine, markChanges } from "../features/run/diff";
import { cx } from "./cx";
import styles from "./DiffPane.module.css";
import { Icon } from "./Icon";

interface DiffPaneProps {
  /** One sentence that says what is compared. */
  heading: string;
  lines: readonly DiffLine[];
}

const signs = {
  context: { sign: " ", spoken: "" },
  remove: { sign: "-", spoken: "Removed: " },
  add: { sign: "+", spoken: "Added: " },
} as const;

/** An inline line diff. The sign column carries the meaning without color. */
export function DiffPane({ heading, lines }: DiffPaneProps) {
  return (
    <div className={styles.pane}>
      <p className={styles.heading}>
        <Icon name="diff" />
        {heading}
      </p>
      <div className={styles.lines}>
        {markChanges(lines).map(({ op, text, changed }, index) => (
          // A diff is a fixed list: a line's position is its identity.
          // biome-ignore lint/suspicious/noArrayIndexKey: lines have no id and are never reordered
          <div key={index} className={cx(styles.line, op !== "context" && styles[op])}>
            <span className={styles.sign} aria-hidden="true">
              {signs[op].sign}
            </span>
            <span>
              <span className="cl-visually-hidden">{signs[op].spoken}</span>
              {changed ? (
                <>
                  {text.slice(0, changed[0])}
                  <span className={styles.word}>{text.slice(changed[0], changed[1])}</span>
                  {text.slice(changed[1])}
                </>
              ) : (
                text
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
