import { cx } from "./cx";
import styles from "./Timeline.module.css";

type Marker = "injection" | "compaction" | "refusal" | "crash";

interface TimelineTurn {
  index: number;
  title: string;
  marker: Marker | null;
}

interface TimelineProps {
  turns: readonly TimelineTurn[];
  /** The `index` of the turn on screen. */
  current: number;
  onSelect: (index: number) => void;
  /** The scenario's payoff line. */
  payoff: string;
}

/** The word shown for each turn marker. */
export const markerSuffix: Record<Marker, string> = {
  injection: "Injection",
  compaction: "Compaction",
  refusal: "Refusal",
  crash: "Crash",
};

/** One button per turn, then the scenario's payoff line. */
export function Timeline({ turns, current, onSelect, payoff }: TimelineProps) {
  return (
    <div className={styles.timeline}>
      <ol className={styles.turns} aria-label="Timeline">
        {turns.map(({ index, title, marker }) => {
          const position = index === current ? "current" : index < current ? "past" : "future";
          return (
            <li key={index}>
              <button
                type="button"
                className={cx(styles.turn, styles[position], marker && styles[marker])}
                aria-current={index === current ? "step" : undefined}
                onClick={() => onSelect(index)}
              >
                <span
                  aria-hidden="true"
                  className={cx(styles.dot, marker ? styles.marked : styles.plain)}
                />
                <span className={styles.text}>
                  <span className={styles.tag}>
                    T{index}
                    {marker ? ` · ${markerSuffix[marker]}` : null}
                  </span>
                  <span className={styles.title}>{title}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className={styles.payoff}>“{payoff}”</p>
    </div>
  );
}
