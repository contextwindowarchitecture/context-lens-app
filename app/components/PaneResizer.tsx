import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import styles from "./controls.module.css";

/** Pixels moved by one arrow-key press. */
export const RESIZE_STEP = 16;

interface PaneResizerProps {
  /** The left pane's width in pixels. */
  value: number;
  /** The narrowest and widest the left pane may be, in pixels. */
  min: number;
  max: number;
  /** Called with the new width, already held between `min` and `max`. */
  onResize: (width: number) => void;
  /** Double-click: back to equal widths. */
  onReset: () => void;
  /** What the handle divides, for its accessible name. */
  label?: string;
}

/** The handle between the two panes. Drag it, or focus it and use the arrow keys. */
export function PaneResizer({
  value,
  min,
  max,
  onResize,
  onReset,
  label = "Resize panes",
}: PaneResizerProps) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const hold = (width: number) => Math.min(max, Math.max(min, width));

  const onKeyDown = (event: KeyboardEvent) => {
    const step =
      event.key === "ArrowLeft" ? -RESIZE_STEP : event.key === "ArrowRight" ? RESIZE_STEP : 0;
    if (step === 0) return;
    event.preventDefault();
    onResize(hold(value + step));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width: value };
  };
  const onPointerMove = (event: PointerEvent) => {
    if (drag.current) onResize(hold(drag.current.width + event.clientX - drag.current.x));
  };
  const endDrag = () => {
    drag.current = null;
  };

  return (
    // A focusable separator is a widget: WAI-ARIA gives it a value and keyboard support.
    // biome-ignore lint/a11y/useSemanticElements: an hr cannot hold the grip or take pointer capture
    <div
      className={styles.resizer}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onReset}
    >
      <span aria-hidden="true" className={styles.grip} />
    </div>
  );
}
