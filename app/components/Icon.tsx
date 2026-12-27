import { cx } from "./cx";
import styles from "./Icon.module.css";

// Path data on a 16 by 16 grid, drawn as round-capped strokes in the current text color.
const paths = {
  check: "M3 8.5l3.2 3.2L13 4.8",
  compressed: "M2.5 4.5h11M2.5 8h7M2.5 11.5h4",
  minus: "M3.5 8h9",
  refused: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM3.8 12.2l8.4-8.4",
  cross: "M4 4l8 8M12 4l-8 8",
  warning: "M8 2.5l6 10.5H2zM8 7v2.5",
  info: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 7.4v3.4M8 5.2v.1",
  copy: "M7 5.5h5a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 12V7A1.5 1.5 0 0 1 7 5.5zM10.5 3.5V3a1 1 0 0 0-1-1H3.5a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1H4",
  chevron: "M6 3.5 10.5 8 6 12.5",
  "chevron-left": "M10 3.5 5.5 8l4.5 4.5",
  "shield-check":
    "M8 1.8l5 1.8v3.9c0 3.2-2.1 5.6-5 6.7-2.9-1.1-5-3.5-5-6.7V3.6zM5.8 8.2l1.6 1.6 2.9-3.1",
  "shield-alert":
    "M8 1.8l5 1.8v3.9c0 3.2-2.1 5.6-5 6.7-2.9-1.1-5-3.5-5-6.7V3.6zM8 5.2v3.2M8 10.6v.1",
  play: "M5 3.2l7.5 4.8L5 12.8z",
  pause: "M5.5 3.5v9M10.5 3.5v9",
  previous: "M11.5 3.5 6 8l5.5 4.5zM4.2 3.5v9",
  next: "M4.5 3.5 10 8l-5.5 4.5zM11.8 3.5v9",
  power: "M8 2v6M4.6 4.4a5 5 0 1 0 6.8 0",
  lock: "M4 7.5h8v6H4zM5.8 7.5V5.2a2.2 2.2 0 0 1 4.4 0v2.3",
  overflow: "M2 5.5h7v5H2zM9 8h5M12 6l2 2-2 2",
  compaction: "M2.5 4h11M5.5 8h5M2.5 12h11",
  diff: "M5 2.5v7M1.5 6h7M9.5 12h5",
} as const;

export type IconName = keyof typeof paths;

interface IconProps {
  name: IconName;
  /** 11, 12, 14, 16 (default), 18 or 20 pixels. */
  size?: "xs" | "sm" | "md" | "base" | "lg" | "xl";
  className?: string | undefined;
}

/** A decorative icon. The control or label beside it carries the meaning in text. */
export function Icon({ name, size = "base", className }: IconProps) {
  return (
    <svg
      className={cx(styles.icon, size === "base" ? undefined : styles[size], className)}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      // The smallest size is drawn heavier so it stays legible.
      strokeWidth={size === "xs" ? 2 : 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
