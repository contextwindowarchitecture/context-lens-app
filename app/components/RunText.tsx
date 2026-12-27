import type { ReactNode } from "react";
import { count } from "../lib/runfile/format";
import { cx } from "./cx";
import styles from "./RunText.module.css";

export interface TextRange {
  readonly start: number;
  readonly end: number;
}

/** Bodies longer than this many lines collapse. */
export const LINE_LIMIT = 40;

/** `text[from, to)` as text nodes, with each range that overlaps it wrapped in a marked span. */
function pieces(text: string, ranges: readonly TextRange[], from: number, to: number): ReactNode[] {
  const out: ReactNode[] = [];
  let at = from;
  const ordered = ranges
    .map(({ start, end }) => ({ start: Math.max(start, from), end: Math.min(end, to) }))
    .filter(({ start, end }) => start < end)
    .sort((a, b) => a.start - b.start);
  for (const { start, end } of ordered) {
    if (start < at) continue;
    if (start > at) out.push(text.slice(at, start));
    out.push(
      <span key={start} className={styles.mark}>
        {text.slice(start, end)}
      </span>,
    );
    at = end;
  }
  if (at < to) out.push(text.slice(at, to));
  return out;
}

interface RunTextProps {
  text: string;
  /** Character ranges to outline, for example an annotated injection. */
  ranges?: readonly TextRange[];
  className?: string | undefined;
}

/**
 * Run-file text as plain text nodes. Past 40 lines the rest sits in a native disclosure that states
 * the line count, so it opens without scripts.
 */
export function RunText({ text, ranges = [], className }: RunTextProps) {
  let cut = -1;
  let lines = 1;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) {
    if (lines === LINE_LIMIT) cut = at;
    lines += 1;
  }
  if (cut === -1) {
    return <div className={cx(styles.text, className)}>{pieces(text, ranges, 0, text.length)}</div>;
  }
  return (
    <div className={className}>
      <div className={styles.text}>{pieces(text, ranges, 0, cut)}</div>
      <details className={styles.more}>
        <summary>
          Show the other {count(lines - LINE_LIMIT, "line")} of {count(lines, "line")}
        </summary>
        <div className={styles.text}>{pieces(text, ranges, cut + 1, text.length)}</div>
      </details>
    </div>
  );
}
