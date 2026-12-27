import { LinkButton } from "../components/Button";
import { MonoTag, StatusBadge } from "../components/badges";
import { ClaimCard, HonestyStrip, StepCard, Wordmark } from "../components/cards";
import { cx } from "../components/cx";
import { Icon } from "../components/Icon";
import { Hero } from "../features/pages/Hero";
import { landingData } from "../features/pages/landing.server";
import { shareMeta } from "../features/pages/meta";
import styles from "../features/pages/pages.module.css";
import { CWA_REPOSITORY_URL, PI_URL, RECEIPTS_PATH, SCENARIOS_PATH, SPEC_URL } from "../lib/paths";
import { truncateHash } from "../lib/runfile/format";
import type { RouteHandle } from "../route-handle";
import type { Route } from "./+types/landing";

export const handle = { staticPage: true } satisfies RouteHandle;

// Fixed wording.
const HEADLINE = "See exactly what your agent saw.";
const SUBHEAD =
  "Context Lens records every model call as a replayable receipt, with a reason for every item in or out.";

const STEPS = [
  [
    "Producers",
    "Each producer emits candidate items in a batch. Every item names one slot and carries one authority.",
  ],
  [
    "Snapshot",
    "The application reads the clock once and freezes the batches, the route policy, the placement profile and the budget.",
  ],
  [
    "Assembler",
    "It admits, resolves, fits and renders, with no I/O and no model calls. It ends assembled or refused.",
  ],
  [
    "Payload + Trace",
    "The exact bytes to send, and a trace of every decision, with the payload's hash and the snapshot's digest.",
  ],
] as const;

// Runs at build time: the hero and the proofs read their values from the run files.
export function loader() {
  return landingData();
}

export const meta: Route.MetaFunction = ({ loaderData }) =>
  loaderData
    ? shareMeta({
        title: HEADLINE,
        description: SUBHEAD,
        url: loaderData.pageUrl,
        image: loaderData.imageUrl,
      })
    : [{ title: "Context Lens" }];

export default function Landing({ loaderData }: Route.ComponentProps) {
  const { hero, deterministic, exclusion, refusal } = loaderData;
  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <div className={cx(styles.barInner, styles.landingBar)}>
          <Wordmark />
          <nav className={styles.nav} aria-label="Site">
            <a className={styles.navLink} href={SCENARIOS_PATH}>
              Scenarios
            </a>
            <a className={styles.navLink} href="#how">
              How it works
            </a>
            <a className={styles.navLink} href={RECEIPTS_PATH}>
              Receipts
            </a>
            <LinkButton variant="primary" href={SCENARIOS_PATH}>
              Run a scenario
            </LinkButton>
          </nav>
        </div>
      </header>

      <main>
        <div className={cx(styles.container, styles.hero)}>
          <div className={styles.heroText}>
            <p className={styles.heroTag}>Flight recorder for AI agent context</p>
            <h1 className={styles.headline}>{HEADLINE}</h1>
            <p className={styles.subhead}>{SUBHEAD}</p>
            <div className={styles.actions}>
              <LinkButton variant="primary" href={SCENARIOS_PATH}>
                Run a scenario
              </LinkButton>
              <LinkButton href={SPEC_URL}>Read the spec</LinkButton>
            </div>
          </div>
          {hero ? <Hero view={hero} /> : null}
        </div>

        <section className={styles.band} aria-labelledby="claims">
          <div className={cx(styles.container, styles.section)}>
            <h2 id="claims" className="cl-visually-hidden">
              What it shows
            </h2>
            <div className={styles.claims}>
              <ClaimCard
                title="Deterministic"
                line="Same snapshot, same bytes, in four languages."
                proof={
                  deterministic ? (
                    <span className={styles.proofLine}>
                      {deterministic.shorts.map((short) => (
                        <MonoTag key={short}>{short}</MonoTag>
                      ))}
                      <span className={styles.ok}>= {truncateHash(deterministic.hash)}</span>
                    </span>
                  ) : null
                }
              />
              <ClaimCard
                title="Explainable"
                line="Every item has a reason."
                proof={
                  exclusion ? (
                    <span className={styles.proofStack}>
                      <span className={styles.proofLine}>
                        {exclusion.itemId}
                        <StatusBadge status="excluded" />
                      </span>
                      <span>{[exclusion.code, exclusion.rule].filter(Boolean).join(" · ")}</span>
                    </span>
                  ) : null
                }
              />
              <ClaimCard
                title="Safe by default"
                line="Refuse, don't silently truncate."
                proof={
                  refusal ? (
                    <span className={styles.proofStack}>
                      <span className={cx(styles.proofLine, styles.bad)}>
                        <Icon name="refused" size="sm" />
                        Refused · {refusal.code}
                      </span>
                      <span>
                        No payload was sent.{refusal.noneShed ? " Nothing was shed first." : null}
                      </span>
                    </span>
                  ) : null
                }
              />
            </div>
          </div>
        </section>

        <section id="how" className={styles.band} aria-labelledby="how-title">
          <div className={cx(styles.container, styles.section)}>
            <h2 id="how-title" className={styles.sectionTitle}>
              How it works
            </h2>
            <div className={styles.steps}>
              {STEPS.map(([title, text], index) => (
                <StepCard key={title} step={`0${index + 1}`} title={title} text={text} />
              ))}
            </div>
          </div>
        </section>

        <div className={cx(styles.band, styles.honestyBand)}>
          <div className={cx(styles.container, styles.honestyInner)}>
            <HonestyStrip flush />
          </div>
        </div>
      </main>

      <footer className={styles.band}>
        <div className={cx(styles.container, styles.footer)}>
          <span>Context Lens</span>
          <nav className={styles.footerLinks} aria-label="Footer">
            <a className={styles.barLink} href={CWA_REPOSITORY_URL}>
              CWA repo
            </a>
            <a className={styles.barLink} href={PI_URL}>
              Pi projects
            </a>
            <a className={styles.barLink} href={RECEIPTS_PATH}>
              Receipts
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
