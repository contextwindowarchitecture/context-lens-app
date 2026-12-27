import type { Segment } from "../features/run/derive";
import { formatNumber } from "../lib/runfile/format";
import { segmentLabel } from "./ContextBar";
import styles from "./SlotLegend.module.css";
import { Swatch } from "./slot-color";

interface SlotLegendProps {
  /** The same segments as the bar, in the same order. Free space has no legend entry. */
  segments: readonly Segment[];
  /** From `markerLabel`, for example "Input budget 8,192". Shown at the far right in the run view. */
  markerLabel?: string;
}

/** Token counts by slot under the bar, then Wrappers, Margin and Reserved output. */
export function SlotLegend({ segments, markerLabel }: SlotLegendProps) {
  return (
    <div className={styles.legend}>
      <ul className={styles.list} aria-label="Tokens by slot">
        {segments.map((segment) =>
          segment.kind === "free" ? null : (
            <li
              key={segment.kind === "slot" ? segment.slot : segment.kind}
              className={styles.entry}
              title={segment.kind === "slot" ? segment.slot : undefined}
            >
              {segment.kind === "slot" ? (
                <Swatch slot={segment.slot} />
              ) : (
                <Swatch kind={segment.kind} />
              )}
              {segmentLabel(segment)}
              <span className={styles.count}>{formatNumber(segment.tokens)}</span>
            </li>
          ),
        )}
      </ul>
      {markerLabel ? (
        <span className={styles.markerEntry}>
          <span aria-hidden="true" className={styles.markerMark} />
          {markerLabel}
        </span>
      ) : null}
    </div>
  );
}
