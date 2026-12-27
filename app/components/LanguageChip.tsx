import { truncateHash } from "../lib/runfile/format";
import { cx } from "./cx";
import styles from "./hash.module.css";
import { Icon } from "./Icon";
import { IdleRing, Spinner } from "./Spinner";

export type ChipState = "idle" | "checking" | "match" | "mismatch" | "refused";

export interface LanguageChipProps {
  /** The assembler's `short` name, for example "TS". */
  short: string;
  /** The assembler's payload hash; null on a refused turn. */
  hash: string | null;
  state: ChipState;
  /** The refusal reason shown after the name in the `refused` state. */
  refusedReason?: string | null;
  /** How the hash was obtained. Only a hash this browser computed is `recomputed`. */
  source?: "recomputed" | "recorded";
}

const stateLabel: Record<ChipState, string> = {
  idle: "not checked",
  checking: "checking",
  match: "match",
  mismatch: "mismatch",
  refused: "refused",
};

const sourceTitle = {
  recomputed: "Recomputed in this browser",
  recorded: "Recorded when the run was assembled",
} as const;

/** One assembler's result: a state mark, the short name, and its hash or refusal reason. */
export function LanguageChip({
  short,
  hash,
  state,
  refusedReason,
  source = "recorded",
}: LanguageChipProps) {
  const value = state === "refused" ? refusedReason : hash === null ? null : truncateHash(hash);
  return (
    <span
      className={cx(styles.chip, (state === "match" || state === "mismatch") && styles[state])}
      title={sourceTitle[source]}
    >
      {state === "checking" ? <Spinner /> : null}
      {state === "idle" || state === "refused" ? <IdleRing /> : null}
      {state === "match" ? <Icon name="check" size="xs" /> : null}
      {state === "mismatch" ? <Icon name="cross" size="xs" /> : null}
      <span className={styles.short}>{short}</span>
      <span className="cl-visually-hidden">{stateLabel[state]}</span>
      {value ? (
        <span
          className={cx(styles.value, state === "refused" && styles.reason)}
          title={state === "refused" ? value : undefined}
        >
          {value}
        </span>
      ) : null}
    </span>
  );
}
