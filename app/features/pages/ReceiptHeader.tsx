import type { ReactNode } from "react";
import { Breadcrumb } from "../../components/cards";
import { cx } from "../../components/cx";
import styles from "./pages.module.css";

/** The top bar of the receipt pages: the breadcrumb, then an optional link on the right. */
export function ReceiptHeader({ place, children }: { place: string; children?: ReactNode }) {
  return (
    <header className={styles.bar}>
      <div className={cx(styles.barInner, styles.receiptBar)}>
        <Breadcrumb place={place} />
        {children}
      </div>
    </header>
  );
}
