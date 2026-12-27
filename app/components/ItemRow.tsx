import {
  type Candidate,
  type ExcludedEntry,
  excludedReason,
  type ItemEntry,
  includedReason,
  type ReasonLine,
  reasonText,
} from "../features/run/derive";
import { formatNumber } from "../lib/runfile/format";
import { AuthorityPill, type BadgeStatus, InjectionTag, StatusBadge } from "./badges";
import { cx } from "./cx";
import styles from "./ItemRow.module.css";
import { SlotDot } from "./slot-color";

type ItemRowProps = {
  selected?: boolean;
  onSelect?: () => void;
  /** Draws the row as plain content with no button, for a page that ships no scripts. */
  still?: boolean;
} & (
  | { kind: "included"; entry: ItemEntry }
  | { kind: "excluded"; entry: ExcludedEntry }
  /** A candidate of a refused turn: offered to the assembler, not rendered. */
  | { kind: "offered"; candidate: Candidate }
);

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** The second line. An excluded line sets its reason code in mono. */
function Reason({ line }: { line: ReasonLine }) {
  if (line.kind !== "excluded") return <span className={styles.reason}>{reasonText(line)}</span>;
  return (
    <span className={styles.reason}>
      <span className={styles.code}>{line.code}</span>
      {line.text ? ` · ${line.text}` : null}
      {line.rule ? ` · ${line.rule}` : null}
    </span>
  );
}

/** One CWA item in the CWA pane. The whole row is a button that toggles its selection. */
export function ItemRow(props: ItemRowProps) {
  const { selected = false, onSelect } = props;
  const candidate = props.kind === "offered" ? props.candidate : props.entry.candidate;
  const id = props.kind === "offered" ? props.candidate.id : props.entry.row.item_id;
  const slot = props.kind === "offered" ? text(candidate?.item.slot) : props.entry.row.slot;
  const authority = text(candidate?.item.authority);
  const source = text(candidate?.item.source);

  let status: BadgeStatus | null = null;
  let reason: ReasonLine | null = null;
  let injected = false;
  let tokens: number | null = null;
  if (props.kind === "included") {
    const { entry } = props;
    status = entry.compressed ? "compressed" : "included";
    injected = entry.annotations.length > 0;
    tokens = entry.row.tokens;
    const line = includedReason(entry);
    // The eligibility text shows only while the row is selected; the other lines always show.
    reason = line.kind !== "eligibility" || selected ? line : null;
  } else if (props.kind === "excluded") {
    status = "excluded";
    reason = excludedReason(props.entry.row);
  }

  const className = cx(
    styles.row,
    injected && styles.annotated,
    props.kind !== "included" && styles[props.kind],
    selected && styles.selected,
    props.still && styles.still,
  );
  const content = (
    <>
      <span className={styles.line}>
        <SlotDot slot={slot} />
        <span className={styles.id}>{id}</span>
        <span className={styles.source}>{source}</span>
        {injected ? <InjectionTag /> : null}
        {tokens === null ? null : <span className={styles.tokens}>{formatNumber(tokens)}</span>}
        {authority === undefined ? null : <AuthorityPill authority={authority} />}
        {status ? <StatusBadge status={status} /> : null}
      </span>
      {reason ? <Reason line={reason} /> : null}
    </>
  );
  if (props.still) return <div className={className}>{content}</div>;
  return (
    <button type="button" className={className} aria-pressed={selected} onClick={onSelect}>
      {content}
    </button>
  );
}
