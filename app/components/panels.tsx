import { reason } from "../lib/runfile/contract";
import type { LoadError } from "../lib/runfile/load";
import type { ModelOutput } from "../lib/runfile/types";
import { MonoTag } from "./badges";
import { cx } from "./cx";
import { Icon } from "./Icon";
import styles from "./panels.module.css";
import { RunText } from "./RunText";

// What the agent loop should do after each refusal. `evidence_required` depends on the recovery action.
const guidance: Record<string, string> = {
  protected_content_over_budget:
    "Instructions, task state or the output contract alone do not fit. Shrink them or raise the budget. Retrying will not help.",
  "evidence_required/request_context":
    "Nothing was lost to budget. Ask the user or run another tool.",
  "evidence_required/precompute_summary":
    "An evidence item was shed for size and had no shorter variant. Have its producer compute one.",
  "evidence_required/retrieve_narrower": "Its variants were also too big. Retrieve less.",
  required_slot_missing:
    "A producer failed to deliver the instructions, the query, or the output contract on a parser route.",
  conflict_unresolved:
    "A declared conflict has no winner under route policy. Ask for context or escalate, as the route says.",
};

/** The guidance sentence for a refusal, or undefined when the published text is enough. */
export function refusalGuidance(code: string, recoveryAction?: string): string | undefined {
  const key = code === "evidence_required" ? `${code}/${recoveryAction}` : code;
  return Object.hasOwn(guidance, key) ? guidance[key] : undefined;
}

interface RefusalPanelProps {
  /** `trace.refused.reason`. */
  reason: string | null;
  /** `trace.recovery.action`, when present. */
  recoveryAction?: string | undefined;
}

/** Shown in place of the payload when the assembly was refused. An alert when it first appears. */
export function RefusalPanel({ reason: code, recoveryAction }: RefusalPanelProps) {
  const published = code === null ? undefined : reason(code);
  const advice = code === null ? undefined : refusalGuidance(code, recoveryAction);
  return (
    <div className={styles.panel} role="alert">
      <p className={styles.header}>
        <Icon name="refused" size="lg" />
        Refused. No payload was sent.
        {code === null ? null : <MonoTag>{code}</MonoTag>}
      </p>
      {published ? (
        <p className={styles.published}>
          {published.text} {published.rule}
        </p>
      ) : null}
      {recoveryAction ? (
        <>
          <p className={styles.label}>Recovery</p>
          <p className={styles.mono}>{recoveryAction}</p>
        </>
      ) : null}
      {advice ? (
        <>
          <p className={styles.label}>What the loop should do</p>
          <p>{advice}</p>
        </>
      ) : null}
    </div>
  );
}

/** A run file that failed to load: the first failing field and what was wrong with it. */
export function ErrorPanel({ error }: { error: LoadError }) {
  return (
    <div className={styles.panel} role="alert">
      <p className={styles.header}>
        <Icon name="refused" size="md" />
        This run file could not be read
      </p>
      <p className={styles.errorText}>{error.message}</p>
      <p>Fix that field and load the file again.</p>
    </div>
  );
}

/** What the model answered. The verdict label is the run file's own text. */
export function ModelReplyCard({ output }: { output: ModelOutput }) {
  return (
    <div className={cx(styles.reply, output.verdict !== "neutral" && styles[output.verdict])}>
      <p className={styles.replyHead}>
        <span>{output.provenance === "scripted" ? "Scripted model reply" : "Model reply"}</span>
        <span className={styles.verdict}>{output.label}</span>
      </p>
      <RunText text={output.text} />
    </div>
  );
}
