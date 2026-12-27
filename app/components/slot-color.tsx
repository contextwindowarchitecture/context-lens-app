import { cx } from "./cx";
import styles from "./slot-color.module.css";

/** The class that sets `--slot-color` for a slot id. An unknown id gets the fallback color. */
export function slotClass(slot: string | undefined): string {
  return cx(styles.slot, slot === undefined ? undefined : styles[slot.replace(".", "-")]);
}

/** An 8px square in the slot's color. Decorative: the slot is always named in text beside it. */
export function SlotDot({ slot }: { slot: string | undefined }) {
  return <span aria-hidden="true" className={cx(slotClass(slot), styles.dot)} />;
}

type SwatchKind = "wrappers" | "margin" | "reserved";

/** A 10px legend square: a slot color, or the Wrappers, Margin or Reserved output fill. */
export function Swatch({ slot, kind }: { slot?: string; kind?: SwatchKind }) {
  const fill = kind ? styles[kind] : slotClass(slot);
  return <span aria-hidden="true" className={cx(styles.swatch, fill)} />;
}
