import { useEffect, useRef, useState } from "react";
import { cx } from "./cx";
import styles from "./hash.module.css";
import { Icon } from "./Icon";
import { tokenMs } from "./token-value";

type CopyState = "idle" | "copied" | "failed";

interface CopyButtonProps {
  /** The exact text placed on the clipboard. */
  text: string;
  /** The button's name, for example "Copy hash". */
  label: string;
}

/**
 * Copies `text`. After a successful copy the name and icon read "Copied" for two seconds and the
 * change is announced politely. A refused clipboard write is announced and the button keeps its name.
 */
export function CopyButton({ text, label }: CopyButtonProps) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    let next: CopyState = "copied";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      next = "failed";
    }
    setState(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setState("idle"),
      tokenMs("--cl-motion-copied-feedback", 2000),
    );
  };

  const copied = state === "copied";
  return (
    <>
      <button
        type="button"
        className={cx(styles.copy, copied && styles.copied)}
        aria-label={copied ? "Copied" : label}
        onClick={copy}
      >
        <Icon name={copied ? "check" : "copy"} size="sm" />
      </button>
      <span className="cl-visually-hidden" role="status">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </>
  );
}

interface ScriptedCopyButtonProps {
  /** The exact text to copy. Omit it to copy the address of the page. */
  text?: string;
  /** The button's name, for example "Copy hash". */
  label: string;
  /** With `text`, the button shows `label` beside the icon; the default is the icon alone. */
  variant?: "icon" | "text";
}

/**
 * The copy button of a page that ships no application scripts. It is rendered hidden;
 * `copy-buttons.js` shows it and makes it work, so a page without JavaScript has no dead button.
 * The script sets `data-copied` for two seconds after a copy and writes the result to the status.
 */
export function ScriptedCopyButton({ text, label, variant = "icon" }: ScriptedCopyButtonProps) {
  return (
    <>
      <button
        type="button"
        className={variant === "icon" ? styles.copy : styles.copyText}
        hidden
        data-copy={text ?? ""}
        data-copy-label={label}
        {...(text === undefined ? { "data-copy-page": "" } : {})}
        {...(variant === "icon" ? { "aria-label": label } : {})}
      >
        <Icon name="copy" size="sm" className={styles.idle} />
        <Icon name="check" size="sm" className={styles.done} />
        {variant === "text" ? (
          <>
            <span className={styles.idle}>{label}</span>
            <span className={styles.done}>Copied</span>
          </>
        ) : null}
      </button>
      <span className="cl-visually-hidden" role="status" />
    </>
  );
}
