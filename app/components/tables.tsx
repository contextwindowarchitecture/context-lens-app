import { candidates, totals } from "../features/run/derive";
import { formatNumber } from "../lib/runfile/format";
import type { RunFile, Turn } from "../lib/runfile/types";
import { InjectionTag, MonoTag, StatusBadge } from "./badges";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { SlotDot } from "./slot-color";
import styles from "./tables.module.css";

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

function SlotCell({ slot }: { slot: string | undefined }) {
  return (
    <td className={styles.mono}>
      {slot === undefined ? null : (
        <span className={cx(styles.cell, styles.slot)}>
          <SlotDot slot={slot} />
          {/* A line may break after the plane's dot; the text is the slot id, unchanged. */}
          <span className={styles.slotId}>
            {slot.split(".").map((part, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one id, in order
              <span key={at}>
                {at === 0 ? null : (
                  <>
                    .<wbr />
                  </>
                )}
                {part}
              </span>
            ))}
          </span>
        </span>
      )}
    </td>
  );
}

/** Every included row in placement order, then every excluded row, then the token totals. */
export function TraceTable({ turn }: { turn: Turn }) {
  const { snapshot, trace } = turn.cwa;
  const byId = candidates(snapshot);
  const compressedById = new Map(trace.compressed.map((row) => [row.item_id, row]));
  const annotated = new Set(turn.annotations.map((annotation) => annotation.cwaItemId));
  const authority = (id: string) => text(byId.get(id)?.item.authority);
  const sums = totals(trace);
  const margin = trace.budget.margin_percent;
  const footer: Array<[string, number]> = sums
    ? [
        ["Item tokens", sums.itemTokens],
        ["Wrappers", sums.wrappers],
        ["Input tokens", sums.used],
        ...(margin === undefined
          ? []
          : ([[`Charged with ${margin}% margin`, sums.charged]] as Array<[string, number]>)),
      ]
    : [];
  footer.push(["Input budget", trace.budget.input]);

  return (
    // The box scrolls sideways on a narrow screen, so the keyboard must be able to reach it.
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs keyboard focus
    <div className={styles.scroll} role="group" aria-label="Trace table" tabIndex={0}>
      <table className={cx(styles.table, styles.trace)}>
        <caption className="cl-visually-hidden">The assembler's decision for each item</caption>
        <colgroup>
          <col className={styles.w20} />
          <col className={styles.w20} />
          <col className={styles.w13} />
          <col className={styles.w15} />
          <col className={styles.w24} />
          <col className={styles.w8} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Slot</th>
            <th scope="col">Authority</th>
            <th scope="col">Status</th>
            <th scope="col">Decision</th>
            <th scope="col" className={styles.number}>
              Tokens
            </th>
          </tr>
        </thead>
        <tbody>
          {trace.included.map((row, index) => {
            const compressed = compressedById.get(row.item_id);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: an item may occur more than once
              <tr key={index}>
                <th scope="row" className={styles.mono}>
                  {row.item_id}
                </th>
                <SlotCell slot={row.slot} />
                <td className={styles.mono}>{authority(row.item_id)}</td>
                <td>
                  <span className={styles.cell}>
                    <StatusBadge status={compressed ? "compressed" : "included"} />
                    {annotated.has(row.item_id) ? <InjectionTag /> : null}
                  </span>
                </td>
                <td className={styles.mono}>
                  {compressed
                    ? `${formatNumber(compressed.from)} → ${formatNumber(compressed.to)}, ${compressed.variant_id}`
                    : row.eligibility}
                </td>
                <td className={styles.number}>{formatNumber(row.tokens)}</td>
              </tr>
            );
          })}
          {trace.excluded.map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list in trace order
            <tr key={index} className={styles.dimmed}>
              <th scope="row" className={styles.mono}>
                {row.item_id}
              </th>
              <SlotCell slot={row.slot ?? text(byId.get(row.item_id)?.item.slot)} />
              <td className={styles.mono}>{authority(row.item_id)}</td>
              <td>
                <StatusBadge status="excluded" />
              </td>
              <td className={styles.mono}>
                {row.reason} · {row.stage}
              </td>
              <td />
            </tr>
          ))}
        </tbody>
        <tfoot>
          {footer.map(([label, value]) => (
            <tr key={label}>
              <th scope="row" colSpan={5}>
                {label}
              </th>
              <td className={styles.number}>{formatNumber(value)}</td>
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  );
}

interface HashTableProps {
  assemblers: RunFile["assemblers"];
  /** `turn.cwa.assemblerResults`, keyed by assembler id. */
  results: Turn["cwa"]["assemblerResults"];
  /** `trace.result.hash`: the value every assembler's hash is compared with. */
  reference: string;
}

/** Each assembler's recorded payload hash, compared with the reference trace's. */
export function HashTable({ assemblers, results, reference }: HashTableProps) {
  return (
    // The box scrolls sideways on a narrow screen, so the keyboard must be able to reach it.
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs keyboard focus
    <div className={styles.scroll} role="group" aria-label="Hash table" tabIndex={0}>
      <table className={cx(styles.table, styles.hashes)}>
        <caption className="cl-visually-hidden">Payload hash recorded by each assembler</caption>
        <colgroup>
          <col className={styles.w26} />
          <col className={styles.w58} />
          <col className={styles.w16} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Assembler</th>
            <th scope="col">sha256 of payload</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {assemblers.map((assembler) => {
            const hash = results[assembler.id]?.hash ?? null;
            return (
              <tr key={assembler.id}>
                <th scope="row">
                  <span className={styles.cell}>
                    <MonoTag>{assembler.short}</MonoTag>
                    {assembler.name}
                    <span className={cx(styles.mono, styles.version)}>{assembler.version}</span>
                  </span>
                </th>
                <td className={styles.mono}>{hash}</td>
                <td>
                  {hash === reference ? (
                    <span className={styles.identical}>
                      <Icon name="check" size="xs" />
                      Identical
                    </span>
                  ) : (
                    <StatusBadge status="mismatch" />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
