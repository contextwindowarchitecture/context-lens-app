import type { ReactNode } from "react";
import { formatNumber } from "../lib/runfile/format";
import { type PayloadSection, payloadSections } from "../lib/runfile/payload";
import styles from "./PayloadBlock.module.css";
import { RunText } from "./RunText";

const sectionLabels: Record<PayloadSection["name"], string> = {
  system: "System",
  tools: "Tools",
  messages: "Messages",
};

interface PayloadBlockProps {
  /** `payload.text`, exactly. */
  text: string;
  /** `trace.context.renderer`. */
  renderer: string;
  /** `payload.bytes`, for the title of the collapsed form. */
  bytes: number;
  /** On the receipt the block sits inside a disclosure titled with the byte count. It starts open. */
  collapsible?: boolean;
  /** The heading level of the section names: one below the heading the block sits under. */
  sectionHeading?: "h3" | "h4";
}

/**
 * The real payload. A structured renderer's text is shown as System, Tools and Messages sections,
 * with a Raw checkbox that shows the exact text. Any other renderer's text is one mono block.
 */
export function PayloadBlock({
  text,
  renderer,
  bytes,
  collapsible = false,
  sectionHeading: SectionHeading = "h4",
}: PayloadBlockProps) {
  const sections = payloadSections(text, renderer);
  let body: ReactNode;
  if (sections === null) {
    body = <RunText text={text} className={styles.plain} />;
  } else {
    body = (
      <div className={styles.body}>
        <div className={styles.toolbar}>
          <label className={styles.rawToggle}>
            <input type="checkbox" />
            Raw
          </label>
        </div>
        <div className={styles.sections}>
          {sections.map(({ name, entries }) => (
            <section key={name} className={styles.section}>
              <SectionHeading className={styles.sectionName}>{sectionLabels[name]}</SectionHeading>
              {entries.map((entry, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: entries are a fixed list and may repeat an id
                <div key={index} className={styles.entry}>
                  <div className={styles.entryId}>{entry.id ?? entry.role}</div>
                  <RunText text={entry.text} />
                </div>
              ))}
            </section>
          ))}
        </div>
        <RunText text={text} className={styles.raw} />
      </div>
    );
  }
  if (!collapsible) return <div className={styles.block}>{body}</div>;
  return (
    <details className={styles.block} open>
      <summary>Assembled payload, {formatNumber(bytes)} bytes</summary>
      {body}
    </details>
  );
}
