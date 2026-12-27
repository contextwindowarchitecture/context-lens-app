// Word-level change ranges for a line diff. Pure: no React, no I/O.

export interface DiffLine {
  readonly op: "context" | "remove" | "add";
  readonly text: string;
}

export interface MarkedLine extends DiffLine {
  /** The changed characters, start inclusive and end exclusive, when the line is half of a pair. */
  readonly changed?: readonly [start: number, end: number];
}

// Runs of digits, runs of letters, runs of white space, and single other characters.
const words = (text: string) => text.match(/\d+|[^\W\d]+|\s+|[^\w\s]/gu) ?? [];

const length = (parts: readonly string[]) => parts.reduce((sum, part) => sum + part.length, 0);

/**
 * The range that differs between two lines, in whole words: what is left of each line after the
 * words they share at the start and at the end. Undefined for a line with nothing left.
 */
export function changedRanges(
  before: string,
  after: string,
): [MarkedLine["changed"], MarkedLine["changed"]] {
  const a = words(before);
  const b = words(after);
  const most = Math.min(a.length, b.length);
  let head = 0;
  while (head < most && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < most - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const start = length(a.slice(0, head));
  const range = (parts: readonly string[], text: string): MarkedLine["changed"] => {
    const end = text.length - length(parts.slice(parts.length - tail));
    return end > start ? [start, end] : undefined;
  };
  return [range(a, before), range(b, after)];
}

/** Marks the changed words of each removed line that an added line follows directly. */
export function markChanges(lines: readonly DiffLine[]): MarkedLine[] {
  const marked: MarkedLine[] = lines.map((line) => ({ ...line }));
  for (let index = 0; index < lines.length - 1; index += 1) {
    const removed = lines[index];
    const added = lines[index + 1];
    if (removed?.op !== "remove" || added?.op !== "add") continue;
    const [before, after] = changedRanges(removed.text, added.text);
    if (before) marked[index] = { ...removed, changed: before };
    if (after) marked[index + 1] = { ...added, changed: after };
  }
  return marked;
}
