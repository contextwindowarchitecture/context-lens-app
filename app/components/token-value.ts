/**
 * A duration token in milliseconds, read from the stylesheet so the value has one source.
 * Returns `fallback` where no document exists or the token is not set.
 */
export function tokenMs(name: `--cl-motion-${string}`, fallback: number): number {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const amount = Number.parseFloat(value);
  if (Number.isNaN(amount)) return fallback;
  return value.endsWith("ms") ? amount : amount * 1000;
}

/** A size token in pixels, read from the stylesheet. Returns `fallback` where it cannot be read. */
export function tokenPx(name: `--cl-size-${string}`, fallback: number): number {
  if (typeof document === "undefined") return fallback;
  const amount = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(name),
  );
  return Number.isNaN(amount) ? fallback : amount;
}
