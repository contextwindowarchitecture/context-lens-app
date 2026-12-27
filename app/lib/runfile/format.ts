// Display formatting. Locale is fixed to en-US.
const grouped = new Intl.NumberFormat("en-US");

/** 8192 becomes "8,192". */
export function formatNumber(value: number): string {
  return grouped.format(value);
}

/** First 4 and last 4 characters around an ellipsis. A string that is not longer than the result is returned whole. */
export function truncateHash(hash: string): string {
  return hash.length <= 9 ? hash : `${hash.slice(0, 4)}…${hash.slice(-4)}`;
}

/** "evidence.tool_results" becomes "Tool results": the part after the plane, underscores as spaces, first letter capitalized. */
export function slotLabel(slot: string): string {
  const name = slot.slice(slot.indexOf(".") + 1).replaceAll("_", " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** "1 item", "2 items", "1,204 items". */
export function count(value: number, singular: string, plural = `${singular}s`): string {
  return `${formatNumber(value)} ${value === 1 ? singular : plural}`;
}
