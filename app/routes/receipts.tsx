import { InjectionTag } from "../components/badges";
import { cx } from "../components/cx";
import { Icon } from "../components/Icon";
import { markerSuffix } from "../components/Timeline";
import styles from "../features/pages/pages.module.css";
import { ReceiptHeader } from "../features/pages/ReceiptHeader";
import { receiptPath } from "../lib/paths";
import { truncateHash } from "../lib/runfile/format";
import { readRuns } from "../lib/runfile/runs.server";
import type { RouteHandle } from "../route-handle";
import type { Route } from "./+types/receipts";

export const handle = { staticPage: true } satisfies RouteHandle;

// Runs at build time: every turn of every run, cut down to what the list shows.
export function loader() {
  return {
    scenarios: readRuns().map(({ scenario, turns }) => ({
      id: scenario.id,
      title: scenario.title,
      summary: scenario.summary,
      turns: turns.map((turn) => ({
        index: turn.index,
        title: turn.title,
        marker: turn.marker,
        hash: turn.cwa.trace.result?.hash ?? null,
      })),
    })),
  };
}

export const meta: Route.MetaFunction = () => [
  { title: "Receipts · Context Lens" },
  { name: "description", content: "One receipt per model call of every recorded run." },
];

/** Every receipt, grouped by scenario. */
export default function Receipts({ loaderData }: Route.ComponentProps) {
  const { scenarios } = loaderData;
  return (
    <div className={styles.page}>
      <ReceiptHeader place="Receipts" />
      <main className={cx(styles.container, styles.receiptMain)}>
        <h1 className={styles.pageTitle}>Receipts</h1>
        {scenarios.length === 0 ? (
          <p className={styles.empty}>No recorded runs are published yet.</p>
        ) : null}
        {scenarios.map((scenario) => (
          <section key={scenario.id} className={styles.receiptSection}>
            <h2 className={styles.sectionTitle}>{scenario.title}</h2>
            <p className={styles.intro}>{scenario.summary}</p>
            <ul className={styles.turnList}>
              {scenario.turns.map((turn) => (
                <li key={turn.index}>
                  <a className={styles.turnLink} href={receiptPath(scenario.id, turn.index)}>
                    <span className={styles.turnName}>
                      Turn {turn.index} · {turn.title}
                      {turn.marker === "injection" ? <InjectionTag /> : null}
                      {turn.marker && turn.marker !== "injection" ? (
                        <span className={styles.turnHash}>{markerSuffix[turn.marker]}</span>
                      ) : null}
                    </span>
                    {turn.hash === null ? (
                      <span className={cx(styles.turnHash, styles.proofLine, styles.bad)}>
                        <Icon name="refused" size="sm" />
                        Refused
                      </span>
                    ) : (
                      <span className={styles.turnHash}>sha256 {truncateHash(turn.hash)}</span>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
}
