import { ContextBar } from "../../components/ContextBar";
import { ItemRow } from "../../components/ItemRow";
import { LanguageChip } from "../../components/LanguageChip";
import { PiBlock } from "../../components/pi";
import { truncateHash } from "../../lib/runfile/format";
import { barSegments, markerPosition, slotGroups, tokensReadout } from "../run/derive";
import type { HeroView } from "./landing.server";
import { heroAnnotation } from "./landing-data";
import styles from "./pages.module.css";

/**
 * One recorded turn, drawn with the run view's components: the bar, what Pi sent, where the
 * annotated text sits in CWA, and the recorded result of each assembler. The annotated row drops
 * in once per loop; nothing else moves, and the recorded results never do.
 */
export function Hero({ view }: { view: HeroView }) {
  const { turn, assemblers } = view;
  const { snapshot, trace } = turn.cwa;
  const annotation = heroAnnotation(turn);
  const annotated =
    annotation?.piBlock === undefined ? undefined : turn.pi.blocks[annotation.piBlock];
  const system = turn.pi.blocks.find((block) => block.group === "system");
  const entries = slotGroups(turn).flatMap((group) => group.entries);
  const governing = entries.find((entry) => entry.candidate?.item.authority === "governing");
  const marked = entries.find((entry) => entry.row.item_id === annotation?.cwaItemId);
  const hash = trace.result?.hash ?? null;

  return (
    <figure className={styles.heroVisual} aria-label="One recorded turn">
      <div className={styles.heroRow}>
        <span>
          {view.scenarioId} · turn {turn.index} of {view.turnCount}
        </span>
        <span>{view.kind}</span>
      </div>
      <div className={styles.heroBar}>
        <div className={styles.heroRow}>
          <span>Context window</span>
          <span className={styles.heroReadout}>{tokensReadout(trace)}</span>
        </div>
        <ContextBar
          segments={barSegments(snapshot, trace)}
          marker={markerPosition(trace)}
          readout={tokensReadout(trace)}
          size="hero"
        />
      </div>
      <div className={styles.miniPanes}>
        <div className={styles.miniPane}>
          <p className={styles.miniHead}>
            <span className={styles.miniName}>Pi</span>
            <span>Reason: Unknown</span>
          </p>
          {system ? <PiBlock role={system.role} text={system.text} /> : null}
          {annotated && annotation ? (
            <PiBlock
              role={annotated.role}
              text={annotated.text}
              note={annotation.note}
              tone="injection"
              ranges={
                annotation.start === undefined || annotation.end === undefined
                  ? []
                  : [{ start: annotation.start, end: annotation.end }]
              }
            />
          ) : null}
        </div>
        <div className={styles.miniPane}>
          <p className={styles.miniHead}>
            <span className={styles.miniName}>CWA</span>
          </p>
          {governing ? <ItemRow kind="included" entry={governing} still /> : null}
          {marked ? (
            <div className={styles.heroDrop}>
              <ItemRow kind="included" entry={marked} still />
            </div>
          ) : null}
        </div>
      </div>
      <div className={styles.heroFooter}>
        {assemblers.map(({ id, short }) => {
          const recorded = turn.cwa.assemblerResults[id]?.hash ?? null;
          return (
            <LanguageChip
              key={id}
              short={short}
              hash={recorded}
              state={recorded !== null && recorded === hash ? "match" : "mismatch"}
              source="recorded"
            />
          );
        })}
        <span>
          {view.agreement}
          {hash === null ? null : ` · ${truncateHash(hash)}`}
        </span>
        {marked ? (
          <label className={styles.heroPause}>
            <input type="checkbox" />
            Pause motion
          </label>
        ) : null}
      </div>
    </figure>
  );
}
