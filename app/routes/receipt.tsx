import { LinkButton } from "../components/Button";
import { ContextBar } from "../components/ContextBar";
import { ScriptedCopyButton } from "../components/CopyButton";
import { cx } from "../components/cx";
import { HashPill } from "../components/HashPill";
import { Icon } from "../components/Icon";
import { ItemRow } from "../components/ItemRow";
import { PayloadBlock } from "../components/PayloadBlock";
import { RefusalPanel } from "../components/panels";
import { SlotLegend } from "../components/SlotLegend";
import { HashTable, TraceTable } from "../components/tables";
import copyButtonsHref from "../features/pages/copy-buttons.js?url&no-inline";
import { shareMeta } from "../features/pages/meta";
import styles from "../features/pages/pages.module.css";
import { ReceiptHeader } from "../features/pages/ReceiptHeader";
import { turnView } from "../features/pages/turn-view.server";
import {
  barSegments,
  markerLabel,
  markerPosition,
  offeredList,
  readout,
} from "../features/run/derive";
import { runFileHref, runTurnPath, trustedRepositoryUrl } from "../lib/paths";
import { count } from "../lib/runfile/format";
import type { RouteHandle } from "../route-handle";
import type { Route } from "./+types/receipt";

export const handle = { staticPage: true } satisfies RouteHandle;

// Runs at build time, once per prerendered turn.
export function loader({ params }: Route.LoaderArgs) {
  return turnView(params.scenarioId, params.turn);
}

export const meta: Route.MetaFunction = ({ loaderData }) => {
  // No data: the address was not built. The error page sets the title.
  if (!loaderData) return [];
  const { scenario, turn, turnCount, tokens, pageUrl, imageUrl } = loaderData;
  return shareMeta({
    title: `${scenario.title} · turn ${turn.index} of ${turnCount}`,
    description: `${turn.title}. ${tokens}.`,
    url: pageUrl,
    image: imageUrl,
  });
};

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

const cwaSide = {
  recorded: "Recorded from Pi with CWA",
  assembled: "Assembled from hand-written snapshots",
};

/** One turn as a page: what was sent, each decision, and the recorded hashes. No scripts needed. */
export default function Receipt({ loaderData }: Route.ComponentProps) {
  const { scenario, assemblers, provenance, turn, turnCount, payloadText } = loaderData;
  const { snapshot, trace } = turn.cwa;
  const segments = barSegments(snapshot, trace);
  const hash = trace.result?.hash;
  const repository = trustedRepositoryUrl(provenance.cwa.specRepository);
  const specification = `${provenance.cwa.spec} · ${provenance.cwa.specCommit}`;
  const profile = trace.profile;
  // On a refused turn the trace names no item the assembler was given and did not exclude.
  const offered = trace.refused.bool ? offeredList(snapshot, trace) : [];

  return (
    <div className={styles.page}>
      <ReceiptHeader place="Receipt">
        <a className={styles.barLink} href={runTurnPath(scenario.id, turn.index)}>
          Open in run view
        </a>
      </ReceiptHeader>
      <main className={cx(styles.container, styles.receiptMain)}>
        <div className={styles.titleRow}>
          <div className={styles.titleBlock}>
            <p className={styles.meta}>
              Receipt · turn {turn.index} of {turnCount} · {scenario.recordedAt}
            </p>
            <h1 className={styles.pageTitle}>{scenario.title}</h1>
            <p className={styles.intro}>
              {hash === undefined
                ? "What the assembler decided for each item on this turn, and why it refused to produce a payload."
                : "What the model was sent on this turn, what the assembler decided for each item, and proof that re-assembling the snapshot produces the same bytes."}
            </p>
            {hash === undefined ? null : (
              <div>
                <HashPill hash={hash} staticPage />
              </div>
            )}
          </div>
          <div className={styles.actions}>
            <ScriptedCopyButton label="Copy link" variant="text" />
            <LinkButton href={runFileHref(loaderData.file)} download={loaderData.file}>
              Download JSON
            </LinkButton>
          </div>
        </div>

        <section className={styles.receiptSection}>
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>Context window</h2>
            <span className={cx(styles.readout, hash === undefined && styles.bad)}>
              {readout(trace)}
            </span>
          </div>
          <ContextBar segments={segments} marker={markerPosition(trace)} readout={readout(trace)} />
          <SlotLegend segments={segments} markerLabel={markerLabel(trace)} />
        </section>

        <section className={styles.receiptSection}>
          <h2 className={styles.sectionTitle}>Trace</h2>
          <TraceTable turn={turn} />
          {offered.length === 0 ? null : (
            <>
              <h3 className={styles.subTitle}>
                Offered, not rendered · {count(offered.length, "item")}
              </h3>
              <ul className={styles.offered}>
                {offered.map((candidate) => (
                  <li key={candidate.id}>
                    <ItemRow kind="offered" candidate={candidate} still />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {hash === undefined || payloadText === null ? (
          <section className={styles.receiptSection}>
            <h2 className={styles.sectionTitle}>Refusal</h2>
            <RefusalPanel reason={trace.refused.reason} recoveryAction={trace.recovery?.action} />
            <p className={styles.under}>{loaderData.agreement}</p>
          </section>
        ) : (
          <>
            <section className={styles.receiptSection}>
              <h2 className={styles.sectionTitle}>Payload</h2>
              <PayloadBlock
                text={payloadText}
                renderer={trace.context.renderer}
                bytes={turn.cwa.payload?.bytes ?? 0}
                collapsible
                sectionHeading="h3"
              />
            </section>
            <section className={styles.receiptSection}>
              <div className={styles.sectionHead}>
                <h2 className={styles.sectionTitle}>Assembler hashes</h2>
                <span
                  className={cx(styles.proofLine, loaderData.allAgree ? styles.ok : styles.bad)}
                >
                  <Icon name={loaderData.allAgree ? "check" : "cross"} size="sm" />
                  {loaderData.agreement}
                </span>
              </div>
              <HashTable
                assemblers={assemblers}
                results={turn.cwa.assemblerResults}
                reference={hash}
              />
              <p className={styles.under}>
                Recorded when this run was assembled. Open the run view to recompute it in your
                browser.
              </p>
            </section>
          </>
        )}

        <section className={styles.receiptSection}>
          <h2 className={styles.sectionTitle}>Provenance</h2>
          <dl className={styles.provenance}>
            <dt>Specification</dt>
            <dd className={styles.mono}>
              {repository ? <a href={repository}>{specification}</a> : specification}
              {repository || !provenance.cwa.specRepository
                ? null
                : ` · ${provenance.cwa.specRepository}`}
            </dd>
            <dt>Tokenizer</dt>
            <dd className={styles.mono}>{text(trace.context.tokenizer)}</dd>
            <dt>Renderer</dt>
            <dd className={styles.mono}>{text(trace.context.renderer)}</dd>
            <dt>Route policy</dt>
            <dd className={styles.mono}>{text(trace.context.route_policy_version)}</dd>
            <dt>Profile</dt>
            <dd className={styles.mono}>
              {profile.id} · version {profile.version}
            </dd>
            <dt>Snapshot digest</dt>
            <dd className={styles.mono}>{text(trace.context.snapshot_digest)}</dd>
            <dt>CWA side</dt>
            <dd>{cwaSide[provenance.cwa.kind]}</dd>
            <dt>Pi side</dt>
            <dd>
              {provenance.pi.kind === "recorded"
                ? ["Recorded from Pi", provenance.pi.version].filter(Boolean).join(" ")
                : "Hand-written"}
            </dd>
          </dl>
        </section>

        <p className={styles.note}>
          <Icon name="info" size="md" className={styles.noteIcon} />
          {loaderData.note} CWA is a draft specification.
        </p>
      </main>
      <script src={copyButtonsHref} defer />
    </div>
  );
}
