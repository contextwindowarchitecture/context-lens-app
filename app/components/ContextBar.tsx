import type { Segment } from "../features/run/derive";
import { formatNumber, slotLabel } from "../lib/runfile/format";
import styles from "./ContextBar.module.css";
import { cx } from "./cx";
import { slotClass } from "./slot-color";

interface ContextBarProps {
  /** From `barSegments`: placed slots with tokens, then Wrappers, Margin, free space, Reserved output. */
  segments: readonly Segment[];
  /** From `markerPosition`: `budget.input / scale`, 0 to 1. */
  marker: number;
  /** From `readout`: the accessible name of a bar that is not interactive, and the table caption. */
  readout: string;
  selectedSlot?: string | null;
  /** Present in the run view only. Makes each slot segment a button. */
  onSelectSlot?: (slot: string) => void;
  size?: "default" | "hero" | "share";
}

const kindLabel = {
  wrappers: "Wrappers",
  margin: "Margin",
  free: "Free",
  reserved: "Reserved output",
} as const;

/** "Tool results" for a slot segment; the fixed label for the others. */
export function segmentLabel(segment: Segment): string {
  return segment.kind === "slot" ? slotLabel(segment.slot) : kindLabel[segment.kind];
}

const percent = (fraction: number) => `${(fraction * 100).toFixed(3)}%`;

/** A fraction as a share, for example "5.6%". */
const share = (fraction: number) => `${(fraction * 100).toFixed(1)}%`;

/**
 * How the input budget is spent, by slot. Positions and widths are SVG geometry attributes, so the
 * bar needs no inline style and renders the same on a page that ships no scripts.
 */
export function ContextBar({
  segments,
  marker,
  readout,
  selectedSlot = null,
  onSelectSlot,
  size = "default",
}: ContextBarProps) {
  // Segments run left to right from zero, except Reserved output, which ends at the right edge.
  let offset = 0;
  const placed = segments.map((segment) => {
    const start = segment.kind === "reserved" ? 1 - segment.fraction : offset;
    offset += segment.fraction;
    return { segment, start };
  });
  const drawn = placed.filter(({ segment }) => segment.kind !== "free");
  const interactive = onSelectSlot !== undefined;

  return (
    <div className={cx(styles.bar, size !== "default" && styles[size])}>
      <svg
        className={styles.track}
        role={interactive ? "group" : "img"}
        aria-label={interactive ? "Context window by slot" : `Context window: ${readout}`}
      >
        <g>
          {drawn.map(({ segment, start }) => {
            const key = segment.kind === "slot" ? segment.slot : segment.kind;
            const geometry = {
              x: percent(start),
              width: percent(segment.fraction),
              height: "100%",
            };
            if (segment.kind === "slot") {
              const dimmed = selectedSlot !== null && selectedSlot !== segment.slot;
              return (
                <rect
                  key={key}
                  className={cx(slotClass(segment.slot), styles.segment, dimmed && styles.dimmed)}
                  {...geometry}
                />
              );
            }
            if (segment.kind === "wrappers")
              return <rect key={key} className={styles.wrappers} {...geometry} />;
            // Margin and Reserved output are CSS gradients, which an SVG shape cannot take as a fill.
            return (
              <foreignObject key={key} {...geometry}>
                <div className={cx(styles.fill, styles[segment.kind])} />
              </foreignObject>
            );
          })}
          {drawn.map(({ segment, start }) =>
            start > 0 ? (
              <line
                key={segment.kind === "slot" ? segment.slot : segment.kind}
                className={styles.gap}
                x1={percent(start)}
                x2={percent(start)}
                y1="0"
                y2="100%"
              />
            ) : null,
          )}
        </g>
        {interactive
          ? drawn.map(({ segment, start }) =>
              segment.kind === "slot" ? (
                <foreignObject
                  key={segment.slot}
                  x={percent(start)}
                  width={percent(segment.fraction)}
                  height="100%"
                >
                  <button
                    type="button"
                    className={styles.hit}
                    aria-label={`${segment.slot}: ${formatNumber(segment.tokens)} tokens`}
                    aria-pressed={selectedSlot === segment.slot}
                    onClick={() => onSelectSlot(segment.slot)}
                  />
                </foreignObject>
              ) : null,
            )
          : null}
      </svg>
      <svg className={styles.marker} aria-hidden="true">
        <line
          className={styles.markerLine}
          x1={percent(marker)}
          x2={percent(marker)}
          y1="0"
          y2="100%"
        />
      </svg>
      {/* A table ignores a width below its content's, so the hiding box is a wrapper. */}
      <div className="cl-visually-hidden">
        <table>
          <caption> Context window by segment: {readout}</caption>
          <thead>
            <tr>
              <th scope="col">Segment</th>
              <th scope="col">Tokens</th>
              <th scope="col">Share of the window</th>
            </tr>
          </thead>
          <tbody>
            {segments.map((segment) => (
              <tr key={segment.kind === "slot" ? segment.slot : segment.kind}>
                <th scope="row">
                  {segment.kind === "slot" ? segment.slot : kindLabel[segment.kind]}
                </th>
                <td>{formatNumber(segment.tokens)}</td>
                <td>{share(segment.fraction)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
