import type { ReactNode } from "react";
import { ContextBar } from "../../components/ContextBar";
import { cx } from "../../components/cx";
import { Icon } from "../../components/Icon";
import { truncateHash } from "../../lib/runfile/format";
import type { RunFile, Turn } from "../../lib/runfile/types";
import { barSegments, markerPosition, readout } from "../run/derive";
import styles from "./pages.module.css";

interface ShareCardProps {
  /** Top right, for example "Receipt". */
  label?: string;
  /** The muted line over the title. */
  meta: string;
  title: string;
  children?: ReactNode;
}

/** A 1200 by 630 card. A build captures it as the picture a shared link shows. */
export function ShareCard({ label, meta, title, children }: ShareCardProps) {
  return (
    <div className={styles.share} data-share-card>
      <div className={styles.shareTop}>
        <span className={styles.shareBrand}>Context Lens</span>
        {label ? <span className={styles.shareLabel}>{label}</span> : null}
      </div>
      <div className={styles.shareMiddle}>
        <p className={styles.shareMeta}>{meta}</p>
        <p className={styles.shareTitle}>{title}</p>
      </div>
      <div className={styles.shareBottom}>{children}</div>
    </div>
  );
}

interface ShareProofProps {
  assemblers: RunFile["assemblers"];
  turn: Turn;
  /** From `agreementText`. */
  agreement: string;
  allAgree: boolean;
}

/** The bar of one turn, then its recorded result: the agreeing assemblers and the hash, or the refusal. */
export function ShareProof({ assemblers, turn, agreement, allAgree }: ShareProofProps) {
  const { snapshot, trace } = turn.cwa;
  const refused = trace.result === null;
  return (
    <>
      <ContextBar
        segments={barSegments(snapshot, trace)}
        marker={markerPosition(trace)}
        readout={readout(trace)}
        size="share"
      />
      {refused ? (
        <p className={cx(styles.shareProof, styles.bad)}>
          <Icon name="refused" size="xl" />
          <span>Refused · {trace.refused.reason}</span>
        </p>
      ) : allAgree ? (
        <p className={styles.shareProof}>
          <Icon name="check" size="xl" className={styles.ok} />
          <span className={styles.ok}>{assemblers.map(({ short }) => short).join(" · ")}</span>
          <span>sha256 {truncateHash(trace.result?.hash ?? "")}</span>
        </p>
      ) : (
        <p className={cx(styles.shareProof, styles.bad)}>
          <Icon name="cross" size="xl" />
          <span>{agreement}</span>
        </p>
      )}
    </>
  );
}
