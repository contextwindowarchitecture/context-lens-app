import { truncateHash } from "../lib/runfile/format";
import { CopyButton, ScriptedCopyButton } from "./CopyButton";
import { cx } from "./cx";
import styles from "./hash.module.css";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";

export type HashPillState = "idle" | "verifying" | "verified";

interface HashPillProps {
  /** All 64 hex characters. The pill shows the first and last four; the button copies all of them. */
  hash: string;
  state?: HashPillState;
  /** On a page that ships no application scripts, the copy button is the scripted one. */
  staticPage?: boolean;
}

const stateText: Record<HashPillState, string> = {
  idle: "",
  verifying: "Verifying: ",
  verified: "Verified: ",
};

/** A truncated sha256 with a copy button. `verified` is for a hash this browser recomputed. */
export function HashPill({ hash, state = "idle", staticPage = false }: HashPillProps) {
  return (
    <span className={cx(styles.pill, state === "idle" ? undefined : styles[state])}>
      {state === "verifying" ? <Spinner /> : null}
      {state === "verified" ? <Icon name="check" size="xs" /> : null}
      <span title={hash}>
        <span className="cl-visually-hidden">{stateText[state]}</span>
        sha256 {truncateHash(hash)}
      </span>
      {staticPage ? (
        <ScriptedCopyButton text={hash} label="Copy hash" />
      ) : (
        <CopyButton text={hash} label="Copy hash" />
      )}
    </span>
  );
}
