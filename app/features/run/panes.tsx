// The bodies of the two panes for each tab. Everything shown is read from the turn.
import type { Dispatch } from "react";
import { cx } from "../../components/cx";
import { DiffPane } from "../../components/DiffPane";
import { ExcludedGroup, LONG_LIST, SlotGroup } from "../../components/groups";
import { Icon } from "../../components/Icon";
import { ItemRow } from "../../components/ItemRow";
import { PayloadBlock } from "../../components/PayloadBlock";
import { ModelReplyCard, RefusalPanel } from "../../components/panels";
import { CompactionDivider, PiBlock, PiGroupHeading, WarningBanner } from "../../components/pi";
import { count } from "../../lib/runfile/format";
import type { RunFile, Turn } from "../../lib/runfile/types";
import { reassemblyNote, replaySentence } from "../verify/status";
import type { VerifyState } from "../verify/verify";
import {
  excludedList,
  offeredList,
  piBlocks,
  replayChangedLines,
  replayIdentical,
  slotGroups,
} from "./derive";
import type { PayloadText } from "./hooks";
import type { RunViewAction, RunViewState, Tab } from "./reducer";
import styles from "./run-view.module.css";

/** Pi's request as blocks under group headings. `withReason` adds "Reason: Unknown" to a block with no note. */
function PiBlocks({ turn, withReason }: { turn: Turn; withReason: boolean }) {
  const blocks = piBlocks(turn);
  return (
    <div className={cx(styles.blocks, blocks.length > LONG_LIST && styles.longBlocks)}>
      {blocks.map(({ index, block, startsGroup, annotations }) => {
        const [annotation] = annotations;
        const ranges = annotations.flatMap(({ start, end }) =>
          start === undefined || end === undefined ? [] : [{ start, end }],
        );
        return (
          <div key={index} className={styles.blockSlot}>
            {startsGroup ? <PiGroupHeading group={block.group} /> : null}
            {block.kind === "compaction" ? (
              <CompactionDivider text={block.text} />
            ) : (
              <PiBlock
                role={block.role}
                text={block.text}
                note={
                  annotation?.note ?? block.note ?? (withReason ? "Reason: Unknown" : undefined)
                }
                tone={annotation ? "injection" : block.changedOnReplay ? "changed" : "default"}
                ranges={ranges}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The Pi pane's body for the selected tab. */
export function PiPaneBody({ turn, tab }: { turn: Turn; tab: Tab }) {
  const { pi } = turn;
  if (tab === "diff") {
    const { replay } = pi;
    if (!replay) {
      return <p className={styles.muted}>No replay of this call was captured for Pi.</p>;
    }
    const changed = replayChangedLines(replay);
    return (
      <>
        {replay.identical ? (
          <p className={cx(styles.verdict, styles.ok)}>
            <Icon name="check" />
            Replay identical
          </p>
        ) : (
          <p className={cx(styles.verdict, styles.differs)}>
            <Icon name="warning" />
            Replay differs: {count(changed, "line")} changed
          </p>
        )}
        <DiffPane heading={`Compared with: ${replay.against}`} lines={replay.diff} />
      </>
    );
  }
  return (
    <>
      {pi.warnings.map((warning) => (
        <WarningBanner key={warning} text={warning} />
      ))}
      <PiBlocks turn={turn} withReason={tab === "trace"} />
      {pi.modelOutput ? <ModelReplyCard output={pi.modelOutput} /> : null}
    </>
  );
}

interface CwaPaneBodyProps {
  run: RunFile;
  turn: Turn;
  state: RunViewState;
  dispatch: Dispatch<RunViewAction>;
  /** The payload as text; null on a refused turn. */
  payload: PayloadText | null;
}

/** What the CWA pane of the Diff tab says about re-assembling this turn's snapshot. */
function ReassemblyReport({
  run,
  turn,
  verify,
}: {
  run: RunFile;
  turn: Turn;
  verify: VerifyState;
}) {
  const { trace } = turn.cwa;
  if (trace.result === null) {
    return (
      <p className={styles.muted}>This call was refused. There is no payload to re-assemble.</p>
    );
  }
  const note = reassemblyNote(verify);
  const same = replayIdentical(run, turn);
  return (
    <>
      <p className={cx(styles.verdict, note.tone !== "muted" && styles[note.tone])}>
        {note.tone === "ok" ? <Icon name="check" /> : null}
        {note.tone === "bad" ? <Icon name="cross" /> : null}
        {note.text}
      </p>
      {verify.reassembledHash === null ? null : (
        <dl className={styles.hashes}>
          <dt>Recorded sha256</dt>
          <dd>{trace.result.hash}</dd>
          <dt>Re-assembled sha256</dt>
          <dd>{verify.reassembledHash}</dd>
        </dl>
      )}
      {turn.replaysTurn === undefined || same === undefined ? null : same ? (
        <p className={styles.muted}>{replaySentence(turn.replaysTurn)}</p>
      ) : (
        <p className={cx(styles.verdict, styles.bad)}>
          <Icon name="cross" />
          The recorded digest or hash differs from turn {turn.replaysTurn}'s.
        </p>
      )}
    </>
  );
}

/** The CWA pane's body for the selected tab. */
export function CwaPaneBody({ run, turn, state, dispatch, payload }: CwaPaneBodyProps) {
  const { snapshot, trace, modelOutput } = turn.cwa;
  const { tab, selectedItemId, groupOverrides } = state;
  const refused = trace.refused.bool;
  const refusal = refused ? (
    <RefusalPanel reason={trace.refused.reason} recoveryAction={trace.recovery?.action} />
  ) : null;

  if (tab === "diff") return <ReassemblyReport run={run} turn={turn} verify={state.verify} />;

  if (tab === "prompt") {
    if (refused) return refusal;
    return (
      <>
        {payload?.status === "ready" ? (
          <PayloadBlock
            text={payload.text}
            renderer={trace.context.renderer}
            bytes={turn.cwa.payload?.bytes ?? 0}
            sectionHeading="h3"
          />
        ) : payload?.status === "failed" ? (
          <p className={cx(styles.verdict, styles.bad)}>
            <Icon name="cross" />
            The payload could not be loaded. {payload.message}
          </p>
        ) : (
          <p className={styles.muted}>Loading the payload…</p>
        )}
        {modelOutput ? <ModelReplyCard output={modelOutput} /> : null}
      </>
    );
  }

  const toggle = (id: string) => dispatch({ type: "item/toggle", id });
  const excluded = excludedList(snapshot, trace);
  const excludedGroup = (
    <ExcludedGroup
      items={excluded.length}
      open={state.excludedOpen}
      onToggle={() => dispatch({ type: "excluded/toggle" })}
    >
      {excluded.map((entry) => (
        <ItemRow
          key={entry.row.item_id}
          kind="excluded"
          entry={entry}
          selected={selectedItemId === entry.row.item_id}
          onSelect={() => toggle(entry.row.item_id)}
        />
      ))}
    </ExcludedGroup>
  );

  if (refused) {
    const offered = offeredList(snapshot, trace);
    const offeredOpen = groupOverrides[OFFERED] ?? true;
    return (
      <>
        {refusal}
        {excludedGroup}
        <ExcludedGroup
          label="Offered, not rendered"
          items={offered.length}
          open={offeredOpen}
          onToggle={() => dispatch({ type: "group/toggle", slot: OFFERED, open: !offeredOpen })}
        >
          {offered.map((candidate) => (
            <ItemRow
              key={candidate.id}
              kind="offered"
              candidate={candidate}
              selected={selectedItemId === candidate.id}
              onSelect={() => toggle(candidate.id)}
            />
          ))}
        </ExcludedGroup>
      </>
    );
  }

  return (
    <>
      {slotGroups(turn, selectedItemId).map((group) => {
        const open = groupOverrides[group.slot] ?? group.defaultOpen;
        return (
          <SlotGroup
            key={group.slot}
            group={group}
            open={open}
            onToggle={() => dispatch({ type: "group/toggle", slot: group.slot, open: !open })}
          >
            {group.entries.map((entry, index) => (
              <ItemRow
                // biome-ignore lint/suspicious/noArrayIndexKey: an item may occur more than once
                key={index}
                kind="included"
                entry={entry}
                selected={selectedItemId === entry.row.item_id}
                onSelect={() => toggle(entry.row.item_id)}
              />
            ))}
          </SlotGroup>
        );
      })}
      {excludedGroup}
      {modelOutput ? <ModelReplyCard output={modelOutput} /> : null}
    </>
  );
}

/** The key under which the "Offered, not rendered" group keeps its open state. No slot has this id. */
const OFFERED = "offered";
