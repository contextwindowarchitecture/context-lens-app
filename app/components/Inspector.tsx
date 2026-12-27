import type { ReactNode } from "react";
import {
  canDirectBehavior,
  candidates,
  effectiveTier,
  filledFields,
  itemStatus,
} from "../features/run/derive";
import { authorityRole, planeOf, reason } from "../lib/runfile/contract";
import { formatNumber } from "../lib/runfile/format";
import type { Turn } from "../lib/runfile/types";
import { Button } from "./Button";
import { StatusBadge } from "./badges";
import { cx } from "./cx";
import styles from "./Inspector.module.css";
import { SlotDot } from "./slot-color";

interface InspectorProps {
  turn: Turn;
  /** The selected item's id, or null. */
  itemId: string | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

interface Row {
  label: string;
  /** One line per entry. */
  lines: ReactNode[];
  mono?: boolean;
}

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** A long value keeps its first and last 16 characters around an ellipsis. */
const middle = (value: string) =>
  value.length <= 36 ? value : `${value.slice(0, 16)}…${value.slice(-16)}`;

/** The definition list of one item: where it came from and what the assembler decided. */
function itemRows(turn: Turn, id: string): Row[] {
  const { snapshot, trace } = turn.cwa;
  const candidate = candidates(snapshot).get(id);
  const item = candidate?.item;
  const included = trace.included.filter((row) => row.item_id === id);
  const compressed = trace.compressed.find((row) => row.item_id === id);
  const excluded = trace.excluded.find((row) => row.item_id === id);
  const slot = included[0]?.slot ?? excluded?.slot ?? text(item?.slot);
  const rows: Row[] = [];
  const add = (label: string, value: string | undefined, mono = false) => {
    if (value !== undefined) rows.push({ label, lines: [value], mono });
  };

  if (slot !== undefined) {
    rows.push({
      label: "Slot",
      mono: true,
      lines: [
        <span key="slot" className={styles.slot}>
          <SlotDot slot={slot} />
          {slot}
        </span>,
      ],
    });
    add("Plane", planeOf(slot)?.name);
  }
  const authority = text(item?.authority);
  if (authority !== undefined) {
    rows.push({
      label: "Authority",
      lines: [
        <span key="value" className={styles.mono}>
          {authority}
        </span>,
        authorityRole(authority)?.name,
        canDirectBehavior(authority) ? "Can direct behavior" : "Cannot direct behavior",
      ],
    });
  }
  add("Trust", text(item?.trust), true);
  add("Injection risk", text(item?.injection_risk), true);
  add("Lineage", text(item?.lineage), true);
  if (candidate) add("Tier", effectiveTier(snapshot, candidate), true);
  if (candidate) {
    const { id: producer, kind } = candidate.producer;
    rows.push({ label: "Producer", mono: true, lines: [producer, kind] });
  }
  add("Source", text(item?.source), true);
  const version = text(item?.source_version);
  add("Source version", version === undefined ? undefined : middle(version), true);
  add("Freshness", text(item?.freshness), true);
  add("Expires", text(item?.expires), true);
  if (compressed) {
    add("Tokens", `${formatNumber(compressed.from)} → ${formatNumber(compressed.to)}`, true);
  } else if (included.length > 0) {
    // Every occurrence counts, as it does in the slot totals.
    add("Tokens", formatNumber(included.reduce((sum, row) => sum + row.tokens, 0)), true);
  }
  if (compressed) {
    rows.push({ label: "Decision", mono: true, lines: [compressed.variant_id, compressed.method] });
  } else if (included[0]) {
    add("Decision", included[0].eligibility, true);
  } else if (excluded) {
    const published = reason(excluded.reason);
    rows.push({
      label: "Decision",
      lines: [
        <span key="code" className={styles.mono}>
          {excluded.reason} · {excluded.stage}
        </span>,
        published?.text,
        published?.rule,
        excluded.duplicate_of === undefined ? undefined : `duplicate_of ${excluded.duplicate_of}`,
        excluded.superseded_by === undefined
          ? undefined
          : `superseded_by ${excluded.superseded_by}`,
      ],
    });
  }
  const filled = filledFields(trace, id);
  if (filled.length > 0) add("Filled by default", filled.join(", "), true);
  return rows;
}

/** The right column: the selected item's fields and the assembler's decision for it. */
export function Inspector({ turn, itemId, collapsed, onToggleCollapsed }: InspectorProps) {
  if (collapsed) {
    return (
      <div className={cx(styles.inspector, styles.collapsed)}>
        <Button
          variant="ghost"
          icon="chevron-left"
          aria-label="Expand inspector"
          aria-expanded={false}
          onClick={onToggleCollapsed}
        />
      </div>
    );
  }
  const status = itemId === null ? null : itemStatus(turn.cwa.trace, itemId);
  return (
    <div className={styles.inspector}>
      <div className={styles.header}>
        <h2 className={styles.title}>Inspector</h2>
        <Button
          variant="ghost"
          icon="chevron"
          aria-label="Collapse inspector"
          aria-expanded={true}
          onClick={onToggleCollapsed}
        />
      </div>
      {/* The details scroll when they are taller than the column, so the keyboard must reach them. */}
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls */}
      <div
        className={styles.body}
        role="group"
        aria-label="Inspector details"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs keyboard focus
        tabIndex={0}
      >
        {itemId === null ? (
          <p className={styles.empty}>
            Select an item, or a slice of the context bar, to see where it came from and what the
            assembler decided.
          </p>
        ) : (
          <>
            <div className={styles.itemHead}>
              <span className={styles.itemId}>{itemId}</span>
              {status === null || status === "not rendered" ? null : (
                <StatusBadge status={status} />
              )}
            </div>
            <dl className={styles.list}>
              {itemRows(turn, itemId).map(({ label, lines, mono }) => (
                <div key={label} className={styles.pair}>
                  <dt>{label}</dt>
                  <dd className={mono ? styles.mono : undefined}>
                    {lines.map((line, index) =>
                      line === undefined || line === null ? null : (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of lines
                        <span key={index}>{line}</span>
                      ),
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>
    </div>
  );
}
