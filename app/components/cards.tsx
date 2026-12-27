import type { ReactNode } from "react";
import { count } from "../lib/runfile/format";
import { LinkButton } from "./Button";
import styles from "./cards.module.css";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

/** The fixed sentence about what the runs are. Its wording does not change. */
export const HONESTY_TEXT =
  "Runs use a scripted model by default. CWA is a draft specification. Pi Durable is experimental.";

/**
 * A full-width band with the fixed sentence. `flush` sets it at the start of a container that
 * already has the band's background and padding.
 */
export function HonestyStrip({ flush = false }: { flush?: boolean }) {
  return (
    <p className={cx(styles.honesty, flush && styles.flush)}>
      <Icon name="info" className={styles.honestyIcon} />
      {HONESTY_TEXT}
    </p>
  );
}

/** The product name as a link up one level. */
export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <a className={styles.wordmark} href={href}>
      Context Lens
    </a>
  );
}

/** The wordmark, a separator, then the current place. */
export function Breadcrumb({ place }: { place: string }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className={styles.breadcrumb}>
        <li>
          <Wordmark />
        </li>
        <li aria-current="page">{place}</li>
      </ol>
    </nav>
  );
}

type ScenarioMarker = "crash" | "refusal" | "injection";

const markerIcons: Record<ScenarioMarker, IconName> = {
  crash: "power",
  refusal: "overflow",
  injection: "shield-alert",
};

interface ScenarioCardProps {
  title: string;
  summary: string;
  payoff: string;
  /** The number of turns in the run file. */
  turns: number;
  estimatedSeconds: number;
  /** The marker the scenario is about; null for a scenario with none. */
  marker: ScenarioMarker | null;
  /** The run view of this scenario. Built by the application from a validated scenario id. */
  href: string;
}

/** One scenario on the picker. */
export function ScenarioCard({
  title,
  summary,
  payoff,
  turns,
  estimatedSeconds,
  marker,
  href,
}: ScenarioCardProps) {
  return (
    <article className={styles.card}>
      <span className={cx(styles.tile, marker && styles[marker])}>
        <Icon name={marker ? markerIcons[marker] : "play"} size="xl" />
      </span>
      <h3 className={styles.cardTitle}>{title}</h3>
      <p className={styles.muted}>{summary}</p>
      <p className={styles.proof}>“{payoff}”</p>
      <div className={styles.footer}>
        <span className={styles.footerMeta}>
          {count(turns, "turn")} · about {estimatedSeconds} s
        </span>
        <LinkButton variant="primary" icon="play" href={href} aria-label={`Run: ${title}`}>
          Run
        </LinkButton>
      </div>
    </article>
  );
}

/** A claim, one line about it, and a small proof in mono. */
export function ClaimCard({
  title,
  line,
  proof,
}: {
  title: string;
  line: string;
  proof: ReactNode;
}) {
  return (
    <article className={styles.card}>
      <h3 className={styles.cardTitle}>{title}</h3>
      <p className={styles.muted}>{line}</p>
      <p className={styles.proof}>{proof}</p>
    </article>
  );
}

/** A numbered step. */
export function StepCard({ step, title, text }: { step: string; title: string; text: string }) {
  return (
    <article className={cx(styles.card, styles.outlined)}>
      <span className={styles.stepNumber}>{step}</span>
      <h3 className={styles.stepTitle}>{title}</h3>
      <p className={styles.muted}>{text}</p>
    </article>
  );
}

/**
 * A progress bar with its label. `value` is 0 to 1 and shows as a percentage; null means the total
 * is unknown, and the bar shows activity without a fraction.
 */
export function ProgressBar({ label, value }: { label: string; value: number | null }) {
  const percent = value === null ? null : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className={styles.progress}>
      <div className={styles.progressHead} aria-hidden="true">
        <span>{label}</span>
        {percent === null ? null : <span className={styles.percent}>{percent}%</span>}
      </div>
      {percent === null ? (
        <progress className={styles.progressBar} aria-label={label} />
      ) : (
        <progress className={styles.progressBar} aria-label={label} max={100} value={percent} />
      )}
    </div>
  );
}

/** Still placeholder blocks shown while a run file loads. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className={styles.skeleton} aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders
        <div key={index} className={styles.skeletonRow} />
      ))}
    </div>
  );
}
