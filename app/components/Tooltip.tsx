import { cloneElement, type ReactElement, useCallback, useEffect, useId, useState } from "react";
import { cx } from "./cx";
import styles from "./Tooltip.module.css";

interface TooltipProps {
  text: string;
  /** One focusable element. It receives `aria-describedby`. */
  children: ReactElement<{ "aria-describedby"?: string }>;
}

/**
 * A text bubble under its trigger: on hover after 300ms, on focus at once. Escape hides it until
 * the pointer or the focus leaves. Showing and hiding is CSS, so it also works on a page that
 * ships no scripts; only Escape needs the script.
 */
export function Tooltip({ text, children }: TooltipProps) {
  const id = useId();
  const [dismissed, setDismissed] = useState(false);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    if (!listening) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDismissed(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [listening]);

  const start = useCallback(() => setListening(true), []);
  const stop = useCallback(() => {
    setListening(false);
    setDismissed(false);
  }, []);

  return (
    // The handlers only track whether the pointer or the focus is inside; the trigger does the work.
    // biome-ignore lint/a11y/noStaticElementInteractions: no action is bound to this element
    <span
      className={cx(styles.anchor, dismissed && styles.dismissed)}
      onMouseEnter={start}
      onMouseLeave={stop}
      onFocus={start}
      onBlur={stop}
    >
      {cloneElement(children, { "aria-describedby": id })}
      <span className={styles.tip} role="tooltip" id={id}>
        <span className={styles.bubble}>{text}</span>
      </span>
    </span>
  );
}
