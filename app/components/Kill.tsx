import { type KeyboardEvent, useEffect, useId, useRef } from "react";
import { truncateHash } from "../lib/runfile/format";
import { Button } from "./Button";
import { MonoTag } from "./badges";
import styles from "./controls.module.css";
import { Icon } from "./Icon";

interface KillButtonProps {
  /** From `killEnabled`: a kill fault follows this turn and the overlay is closed. */
  enabled: boolean;
  onKill: () => void;
}

/** Ends the agent process. Stays focusable while unavailable, so its title can be read. */
export function KillButton({ enabled, onKill }: KillButtonProps) {
  return (
    <Button
      variant="danger"
      icon="power"
      aria-disabled={!enabled}
      title={
        enabled
          ? "Terminate the agent process now"
          : "Available on the crash scenario, at the snapshot turn"
      }
      onClick={enabled ? onKill : undefined}
    >
      Kill process
    </Button>
  );
}

interface KillOverlayProps {
  /** The fault's `point`. */
  point: string;
  /** `trace.context.snapshot_digest` of the turn the fault follows. */
  snapshotDigest: string;
  onRestart: () => void;
}

/**
 * Covers its nearest positioned ancestor, which is the workspace. Focus moves to Restart and stays
 * there until it is pressed.
 */
export function KillOverlay({ point, snapshotDigest, onRestart }: KillOverlayProps) {
  const restart = useRef<HTMLButtonElement>(null);
  const labelId = useId();
  const pointId = useId();

  useEffect(() => restart.current?.focus(), []);

  // Restart is the only control: Tab keeps the focus on it.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Tab") return;
    event.preventDefault();
    restart.current?.focus();
  };

  return (
    <div className={styles.scrim}>
      <div
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={labelId}
        aria-describedby={pointId}
        onKeyDown={onKeyDown}
      >
        <span className={styles.powerTile}>
          <Icon name="power" size="xl" />
        </span>
        <p id={labelId} className={styles.dialogLabel}>
          Process terminated at:
        </p>
        <p id={pointId} className={styles.dialogPoint}>
          {point}
        </p>
        <MonoTag title={snapshotDigest}>snapshot {truncateHash(snapshotDigest)}</MonoTag>
        <Button ref={restart} variant="primary" onClick={onRestart}>
          Restart
        </Button>
      </div>
    </div>
  );
}
