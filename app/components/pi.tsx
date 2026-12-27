import { cx } from "./cx";
import { Icon } from "./Icon";
import styles from "./pi.module.css";
import { RunText, type TextRange } from "./RunText";

const groupLabels = {
  system: "System prompt",
  messages: "Messages",
  tool_results: "Tool results",
} as const;

/** The small heading over the blocks of one group of Pi's request. */
export function PiGroupHeading({ group }: { group: keyof typeof groupLabels }) {
  return <h3 className={styles.groupHeading}>{groupLabels[group]}</h3>;
}

interface PiBlockProps {
  /** The block's `role`, for example "tool_result · fetch:README.md". */
  role?: string | undefined;
  text: string;
  /**
   * Right of the role. Trace tab: "Reason: Unknown". Prompt tab: nothing. For an annotated block,
   * the annotation's note; for a block changed on replay, the block's note.
   */
  note?: string | undefined;
  tone?: "default" | "injection" | "changed";
  /** Annotated ranges of `text`, outlined. */
  ranges?: readonly TextRange[];
}

/** One message or section of Pi's request. */
export function PiBlock({ role, text, note, tone = "default", ranges }: PiBlockProps) {
  return (
    <div className={cx(styles.block, tone !== "default" && styles[tone])}>
      <div className={styles.head}>
        <span>{role}</span>
        {note ? <span className={styles.note}>{note}</span> : null}
      </div>
      <RunText text={text} {...(ranges ? { ranges } : {})} />
    </div>
  );
}

/** A rule inside the Messages group where Pi summarized earlier messages. `text` is the block's text. */
export function CompactionDivider({ text }: { text: string }) {
  return (
    <p className={styles.divider}>
      <Icon name="compaction" size="sm" />
      {text}
    </p>
  );
}

/** One of `pi.warnings[]`, at the top of the Pi pane. */
export function WarningBanner({ text }: { text: string }) {
  return (
    <p className={styles.banner}>
      <Icon name="warning" />
      {text}
    </p>
  );
}
