import { Children, type ReactNode, useId } from "react";
import { groupMeta, type SlotGroup as SlotGroupData } from "../features/run/derive";
import { count, slotLabel } from "../lib/runfile/format";
import { cx } from "./cx";
import styles from "./groups.module.css";
import { Icon } from "./Icon";
import { Swatch } from "./slot-color";

/** Each child becomes one list item. */
/** Above this many rows a list skips layout and paint for rows that are off screen. */
export const LONG_LIST = 200;

function Rows({ id, open, children }: { id: string; open: boolean; children: ReactNode }) {
  const long = Children.count(children) > LONG_LIST;
  return (
    <ul id={id} className={cx(styles.rows, long && styles.long)} hidden={!open}>
      {Children.map(children, (child) => (child ? <li>{child}</li> : null))}
    </ul>
  );
}

interface SlotGroupProps {
  group: SlotGroupData;
  open: boolean;
  onToggle: () => void;
  /** One ItemRow per entry of the group. */
  children: ReactNode;
}

/** A collapsible heading for one slot, then its rows. */
export function SlotGroup({ group, open, onToggle, children }: SlotGroupProps) {
  const id = useId();
  return (
    <section className={styles.group}>
      <h3 className={styles.heading}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
        >
          <Icon name="chevron" size="sm" className={styles.chevron} />
          <Swatch slot={group.slot} />
          <span title={group.slot}>{slotLabel(group.slot)}</span>
          <span className={styles.meta}>{groupMeta(group, open)}</span>
        </button>
      </h3>
      <Rows id={id} open={open}>
        {children}
      </Rows>
    </section>
  );
}

interface ExcludedGroupProps {
  /** "Excluded", or "Offered, not rendered" under a refusal. */
  label?: string;
  /** The number of rows. The group is not rendered for zero. */
  items: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/** The rows of `trace.excluded[]` behind a toggle, below the slot groups. */
export function ExcludedGroup({
  label = "Excluded",
  items,
  open,
  onToggle,
  children,
}: ExcludedGroupProps) {
  const id = useId();
  if (items === 0) return null;
  return (
    <section className={styles.group}>
      <h3 className={styles.heading}>
        <button
          type="button"
          className={cx(styles.toggle, styles.tall)}
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
        >
          <Icon name="chevron" size="sm" className={styles.chevron} />
          {label} · {count(items, "item")}
        </button>
      </h3>
      <Rows id={id} open={open}>
        {children}
      </Rows>
    </section>
  );
}
