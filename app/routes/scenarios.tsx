import { Breadcrumb, ScenarioCard } from "../components/cards";
import { Icon } from "../components/Icon";
import { ModeToggle } from "../components/ModeToggle";
import styles from "../features/pages/pages.module.css";
import { scenarioMarker } from "../features/run/derive";
import { runPath } from "../lib/paths";
import { readIndex, readRun } from "../lib/runfile/runs.server";
import type { RouteHandle } from "../route-handle";
import type { Route } from "./+types/scenarios";

export const handle = { staticPage: true } satisfies RouteHandle;

// Runs at build time. The cards come from index.json; the marker on each is derived from its run file.
export function loader() {
  return {
    scenarios: readIndex().map((entry) => ({ ...entry, marker: scenarioMarker(readRun(entry)) })),
  };
}

export const meta: Route.MetaFunction = () => [
  { title: "Scenarios · Context Lens" },
  { name: "description", content: "Recorded runs of one agent on Pi alone and on Pi with CWA." },
];

/** The scenario picker: one card per entry of index.json. */
export default function Scenarios({ loaderData }: Route.ComponentProps) {
  const { scenarios } = loaderData;
  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <div className={`${styles.barInner} ${styles.pickerBar}`}>
          <Breadcrumb place="Scenarios" />
        </div>
      </header>
      <main className={`${styles.container} ${styles.pickerMain}`}>
        <div className={styles.titleRow}>
          <div className={styles.titleBlock}>
            <h1 className={styles.pageTitle}>Choose a scenario</h1>
            <p className={styles.intro}>
              Each run plays the same agent twice, once on Pi alone and once on Pi with CWA, so you
              can compare what the model was sent.
            </p>
          </div>
          <div className={styles.modeBlock}>
            <span className={styles.modeLabel}>Mode</span>
            <ModeToggle />
          </div>
        </div>
        <h2 className="cl-visually-hidden">Scenarios</h2>
        {scenarios.length === 0 ? (
          <p className={styles.empty}>No recorded runs are published yet.</p>
        ) : (
          <div className={styles.cards}>
            {scenarios.map((scenario) => (
              <ScenarioCard
                key={scenario.id}
                title={scenario.title}
                summary={scenario.summary}
                payoff={scenario.payoff}
                turns={scenario.turns}
                estimatedSeconds={scenario.estimatedSeconds}
                marker={scenario.marker}
                href={runPath(scenario.id)}
              />
            ))}
          </div>
        )}
        <p className={styles.note}>
          <Icon name="info" size="md" className={styles.noteIcon} />
          Recorded runs use a scripted model. The hosted demo is recorded-only.
        </p>
      </main>
    </div>
  );
}
