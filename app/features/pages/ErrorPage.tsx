import { cx } from "../../components/cx";
import { RECEIPTS_PATH, SCENARIOS_PATH } from "../../lib/paths";
import styles from "./pages.module.css";
import { ReceiptHeader } from "./ReceiptHeader";

export type ErrorPageKind = "receipt-not-found" | "not-found" | "failed";

const wording: Record<ErrorPageKind, { place: string; title: string; text: string }> = {
  "receipt-not-found": {
    place: "Not found",
    title: "Receipt not found",
    text: "No receipt is published at this address.",
  },
  "not-found": {
    place: "Not found",
    title: "Page not found",
    text: "Nothing is published at this address.",
  },
  failed: {
    place: "Error",
    title: "This page could not be shown",
    text: "Reload the page, or start again from one of the lists below.",
  },
};

interface ErrorPageProps {
  kind: ErrorPageKind;
  /** The error's message. Passed by a development server only; a built site shows none. */
  detail?: string | undefined;
}

/**
 * Shown in place of a page that does not exist or failed to load. It sets the document title and
 * asks search engines not to index the address, which answers with status 200 on a static host.
 */
export function ErrorPage({ kind, detail }: ErrorPageProps) {
  const { place, title, text } = wording[kind];
  return (
    <div className={styles.page}>
      <title>{`${title} · Context Lens`}</title>
      <meta name="robots" content="noindex" />
      <ReceiptHeader place={place} />
      <main className={cx(styles.container, styles.receiptMain)}>
        <div className={styles.messageBlock}>
          <h1 className={styles.pageTitle}>{title}</h1>
          <p className={styles.intro}>{text}</p>
          {detail ? <p className={styles.meta}>{detail}</p> : null}
        </div>
        <ul className={styles.turnList}>
          <li>
            <a className={styles.turnLink} href={RECEIPTS_PATH}>
              All receipts
            </a>
          </li>
          <li>
            <a className={styles.turnLink} href={SCENARIOS_PATH}>
              Scenarios
            </a>
          </li>
        </ul>
      </main>
    </div>
  );
}
