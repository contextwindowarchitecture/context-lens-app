import { Button } from "./Button";
import { cx } from "./cx";
import { HashPill, type HashPillState } from "./HashPill";
import { LanguageChip, type LanguageChipProps } from "./LanguageChip";
import styles from "./VerifyStrip.module.css";

export interface VerifyStatus {
  text: string;
  tone: "muted" | "ok" | "bad";
}

interface VerifyStripProps {
  /** One chip per entry in the run file's `assemblers`, in order. */
  chips: readonly (LanguageChipProps & { id: string })[];
  status: VerifyStatus;
  /** Disabled while a check runs and on a refused turn. */
  verifyDisabled?: boolean;
  onVerify?: () => void;
  /** The payload's sha256; null on a refused turn, where there is no pill. */
  payloadHash: string | null;
  hashState?: HashPillState;
  receiptHref: string;
  /** Shown beside a mismatch status. */
  diffHref?: string;
}

/** The dock's bottom row: the verify button, one chip per assembler, the status line and the hash. */
export function VerifyStrip({
  chips,
  status,
  verifyDisabled,
  onVerify,
  payloadHash,
  hashState,
  receiptHref,
  diffHref,
}: VerifyStripProps) {
  return (
    <div className={styles.strip}>
      <Button variant="inverse" icon="shield-check" disabled={verifyDisabled} onClick={onVerify}>
        Verify replay
      </Button>
      <ul className={styles.chips} aria-label="Assemblers">
        {chips.map(({ id, ...chip }) => (
          <li key={id}>
            <LanguageChip {...chip} />
          </li>
        ))}
      </ul>
      <p className={cx(styles.status, status.tone !== "muted" && styles[status.tone])}>
        <span aria-live="polite">{status.text}</span>
        {diffHref ? (
          <>
            {" "}
            <a href={diffHref}>Open the Diff tab</a>
          </>
        ) : null}
      </p>
      {payloadHash ? <HashPill hash={payloadHash} state={hashState ?? "idle"} /> : null}
      <a className={styles.link} href={receiptHref}>
        Open receipt
      </a>
    </div>
  );
}
