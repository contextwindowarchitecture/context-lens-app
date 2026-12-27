// The component gallery: every component in every state, fed from the fixture run files.
// Development only. The route that renders it exists in a fixture build and nowhere else.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button, LinkButton } from "../../components/Button";
import {
  AuthorityPill,
  InjectionTag,
  MonoTag,
  StagedChip,
  StatusBadge,
} from "../../components/badges";
import { ContextBar } from "../../components/ContextBar";
import {
  Breadcrumb,
  ClaimCard,
  HonestyStrip,
  ProgressBar,
  ScenarioCard,
  Skeleton,
  StepCard,
  Wordmark,
} from "../../components/cards";
import { cx } from "../../components/cx";
import { DiffPane } from "../../components/DiffPane";
import { ExcludedGroup, SlotGroup } from "../../components/groups";
import { HashPill } from "../../components/HashPill";
import { Inspector } from "../../components/Inspector";
import { ItemRow } from "../../components/ItemRow";
import { KillButton, KillOverlay } from "../../components/Kill";
import { LanguageChip } from "../../components/LanguageChip";
import { ModeToggle } from "../../components/ModeToggle";
import { PaneResizer } from "../../components/PaneResizer";
import { PayloadBlock } from "../../components/PayloadBlock";
import { ErrorPanel, ModelReplyCard, RefusalPanel } from "../../components/panels";
import { CompactionDivider, PiBlock, PiGroupHeading, WarningBanner } from "../../components/pi";
import { SlotLegend } from "../../components/SlotLegend";
import { panelId, Tabs, tabId, viewTabs } from "../../components/Tabs";
import { Timeline } from "../../components/Timeline";
import { Tooltip } from "../../components/Tooltip";
import { type Speed, Transport } from "../../components/Transport";
import { HashTable, TraceTable } from "../../components/tables";
import { tokenPx } from "../../components/token-value";
import { VerifyStrip } from "../../components/VerifyStrip";
import { runPath } from "../../lib/paths";
import { authorityValues } from "../../lib/runfile/contract";
import { formatNumber, truncateHash } from "../../lib/runfile/format";
import { parseRunFile } from "../../lib/runfile/load";
import type { RunFile, Turn } from "../../lib/runfile/types";
import {
  barSegments,
  excludedList,
  killEnabled,
  markerLabel,
  markerPosition,
  offeredList,
  readout,
  scenarioMarker,
  slotGroups,
} from "../run/derive";
import styles from "./gallery.module.css";
import {
  elevenSlots,
  FIXTURE_IDS,
  type Fixtures,
  refusalVariants,
  reversed,
  tenTurns,
  turnOf,
  verifySamples,
} from "./samples";

function Section({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.section} id={id} aria-labelledby={`${id}-title`}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle} id={`${id}-title`}>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** One state of a component, under its name. */
function State({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className={styles.state}>
      <h3 className={styles.stateName}>{name}</h3>
      {children}
    </div>
  );
}

function Bar({
  name,
  cwa,
  size,
  interactive = false,
}: {
  name: string;
  cwa: Pick<Turn["cwa"], "snapshot" | "trace">;
  size?: "hero" | "share";
  interactive?: boolean;
}) {
  const [slot, setSlot] = useState<string | null>(null);
  const segments = barSegments(cwa.snapshot, cwa.trace);
  const refused = cwa.trace.refused.bool;
  return (
    <div className={cx(styles.state, size === "hero" && styles.hero)}>
      <div className={styles.sectionHead}>
        <h3 className={styles.stateName}>{name}</h3>
        <span className={cx(styles.readout, refused && styles.refusedReadout)}>
          {readout(cwa.trace)}
        </span>
      </div>
      <ContextBar
        segments={segments}
        marker={markerPosition(cwa.trace)}
        readout={readout(cwa.trace)}
        {...(size ? { size } : {})}
        {...(interactive
          ? {
              selectedSlot: slot,
              onSelectSlot: (next: string) => setSlot((now) => (now === next ? null : next)),
            }
          : {})}
      />
      <SlotLegend segments={segments} markerLabel={markerLabel(cwa.trace)} />
    </div>
  );
}

/** The CWA pane of one turn: slot groups, then the excluded rows. */
function CwaPane({ turn }: { turn: Turn }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [excludedOpen, setExcludedOpen] = useState(true);
  const groups = slotGroups(turn, selected);
  const excluded = excludedList(turn.cwa.snapshot, turn.cwa.trace);
  const toggle = (id: string) => setSelected((now) => (now === id ? null : id));
  return (
    <div className={styles.list}>
      {groups.map((group) => {
        const open = toggled[group.slot] ?? group.defaultOpen;
        return (
          <SlotGroup
            key={group.slot}
            group={group}
            open={open}
            onToggle={() => setToggled((now) => ({ ...now, [group.slot]: !open }))}
          >
            {group.entries.map((entry, index) => (
              <ItemRow
                // biome-ignore lint/suspicious/noArrayIndexKey: an item may occur more than once
                key={index}
                kind="included"
                entry={entry}
                selected={selected === entry.row.item_id}
                onSelect={() => toggle(entry.row.item_id)}
              />
            ))}
          </SlotGroup>
        );
      })}
      <ExcludedGroup
        items={excluded.length}
        open={excludedOpen}
        onToggle={() => setExcludedOpen((now) => !now)}
      >
        {excluded.map((entry) => (
          <ItemRow
            key={entry.row.item_id}
            kind="excluded"
            entry={entry}
            selected={selected === entry.row.item_id}
            onSelect={() => toggle(entry.row.item_id)}
          />
        ))}
      </ExcludedGroup>
    </div>
  );
}

function TimelineDemo({ run, name }: { run: RunFile; name: string }) {
  const [current, setCurrent] = useState(Math.min(3, run.turns.length));
  return (
    <State name={name}>
      <div className={cx(styles.frame, styles.canvas)}>
        <Timeline
          turns={run.turns}
          current={current}
          onSelect={setCurrent}
          payoff={run.scenario.payoff}
        />
      </div>
    </State>
  );
}

function TabsDemo() {
  const [selected, setSelected] = useState("trace");
  return (
    <div className={styles.frame}>
      <Tabs base="demo" selected={selected} onSelect={setSelected} />
      {viewTabs.map((tab) => (
        <div
          key={tab.id}
          className={styles.panel}
          role="tabpanel"
          id={panelId("demo", tab.id)}
          aria-labelledby={tabId("demo", tab.id)}
          hidden={tab.id !== selected}
          // The panel has no focusable content, so the panel itself takes the focus after the tab.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the tabs pattern asks for this
          tabIndex={0}
        >
          Panel of the {tab.label} tab
        </div>
      ))}
    </div>
  );
}

function ResizerDemo() {
  const box = useRef<HTMLDivElement>(null);
  const [limits, setLimits] = useState({ min: 0, max: 0 });
  const [width, setWidth] = useState(0);

  // Measured once: each pane keeps the minimum pane width, or half the space when it is narrower.
  useEffect(() => {
    const total = box.current?.clientWidth ?? 0;
    const min = Math.min(tokenPx("--cl-size-pane-min", 320), total / 2);
    setLimits({ min, max: total - min });
    setWidth(total / 2);
  }, []);

  // The width is a custom property set from script, so no element carries a style attribute in markup.
  useEffect(() => {
    if (width > 0) box.current?.style.setProperty("--pane-left", `${width}px`);
  }, [width]);

  return (
    <div ref={box} className={styles.panes}>
      <div className={cx(styles.pane, styles.paneLeft)}>{Math.round(width)} px</div>
      <PaneResizer
        value={width}
        min={limits.min}
        max={limits.max}
        onResize={setWidth}
        onReset={() => setWidth((limits.min + limits.max) / 2)}
      />
      <div className={styles.pane}>
        Arrow keys move the handle by 16 px. Double-click resets it.
      </div>
    </div>
  );
}

function TransportDemo() {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [turn, setTurn] = useState(1);
  return (
    <div className={styles.inline}>
      <Transport
        playing={playing}
        speed={speed}
        canPrevious={turn > 1}
        canNext={turn < 4}
        onPrevious={() => setTurn((now) => now - 1)}
        onPlayPause={() => setPlaying((now) => !now)}
        onNext={() => setTurn((now) => now + 1)}
        onSpeed={setSpeed}
      />
      <span className={styles.readout}>
        Turn {turn} of 4 · {playing ? "playing" : "paused"} · {speed}×
      </span>
    </div>
  );
}

function KillDemo({ run }: { run: RunFile }) {
  const [open, setOpen] = useState(false);
  const fault = run.faults[0];
  if (!fault) return null;
  const turn = turnOf(run, fault.afterTurn);
  return (
    <>
      <div className={styles.row}>
        <State name={`Disabled: turn 1 of ${run.scenario.id}`}>
          <KillButton enabled={killEnabled(run, 1, false)} onKill={() => {}} />
        </State>
        <State name={`Enabled: turn ${fault.afterTurn}. Press it to open the overlay.`}>
          <KillButton
            enabled={killEnabled(run, fault.afterTurn, open)}
            onKill={() => setOpen(true)}
          />
        </State>
      </div>
      <State name="Kill overlay, over a stand-in for the workspace">
        <div className={styles.overlayStage}>
          <Skeleton rows={4} />
          {open ? (
            <KillOverlay
              point={fault.point}
              snapshotDigest={turn.cwa.trace.context.snapshot_digest}
              onRestart={() => setOpen(false)}
            />
          ) : null}
        </div>
      </State>
    </>
  );
}

function InspectorDemo({
  turn,
  itemId,
  name,
}: {
  turn: Turn;
  itemId: string | null;
  name: string;
}) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <State name={name}>
      <div className={styles.inspectorFrame}>
        <Inspector
          turn={turn}
          itemId={itemId}
          collapsed={collapsed}
          onToggleCollapsed={() => setCollapsed((now) => !now)}
        />
      </div>
    </State>
  );
}

/** A loader error from a real call: a file that names a version this build does not read. */
const versionError = parseRunFile('{"format":"context-lens.run","version":"9.9.0"}');

export function Gallery({ fixtures }: { fixtures: Fixtures }) {
  const injection = fixtures["prompt-injection"];
  const overflow = fixtures.overflow;
  const crash = fixtures["crash-resume"];

  const injectionTurn = turnOf(injection, 3);
  const compressedTurn = turnOf(overflow, 2);
  const refusedTurn = turnOf(overflow, 4);
  const replayTurn = turnOf(crash, 5);

  const annotation = injectionTurn.annotations[0];
  const annotatedBlock =
    annotation?.piBlock === undefined ? undefined : injectionTurn.pi.blocks[annotation.piBlock];
  const changedBlock = replayTurn.pi.blocks.find((block) => block.changedOnReplay);
  const compaction = compressedTurn.pi.blocks.find((block) => block.kind === "compaction");
  const longBlock = compressedTurn.pi.blocks.find((block) => block.text.split("\n").length > 40);
  const systemBlock = injectionTurn.pi.blocks[0];
  const warning = overflow.turns.flatMap((turn) => turn.pi.warnings)[0];

  const groups = slotGroups(injectionTurn);
  const entries = groups.flatMap((group) => group.entries);
  const plain = entries.find((entry) => entry.annotations.length === 0);
  const annotated = entries.find((entry) => entry.annotations.length > 0);
  const compressed = slotGroups(compressedTurn)
    .flatMap((group) => group.entries)
    .find((entry) => entry.compressed);
  const excludedWithCandidate = excludedList(
    compressedTurn.cwa.snapshot,
    compressedTurn.cwa.trace,
  )[0];
  const excludedAlone = excludedList(injectionTurn.cwa.snapshot, injectionTurn.cwa.trace).find(
    (entry) => entry.candidate === undefined,
  );
  const offered = offeredList(refusedTurn.cwa.snapshot, refusedTurn.cwa.trace);

  const payload = injectionTurn.cwa.payload;
  const hash = payload?.sha256 ?? "";
  const reference = injectionTurn.cwa.trace.result?.hash ?? "";
  const lastAssembler = injection.assemblers[injection.assemblers.length - 1];
  const mismatched =
    lastAssembler === undefined
      ? injectionTurn.cwa.assemblerResults
      : {
          ...injectionTurn.cwa.assemblerResults,
          [lastAssembler.id]: {
            ...injectionTurn.cwa.assemblerResults[lastAssembler.id],
            hash: reversed(reference),
          },
        };
  const reply = injectionTurn.pi.modelOutput;
  const cwaReply = injectionTurn.cwa.modelOutput;

  const [offeredOpen, setOfferedOpen] = useState(true);

  return (
    <main className={styles.page}>
      <div className={styles.intro}>
        <h1 className={styles.title}>Components</h1>
        <p className={styles.muted}>
          Every component in every state, read from the fixture run files. A state the fixtures do
          not contain is built from a changed copy of fixture data, and its name says so.
        </p>
      </div>

      <Section id="context-bar" title="Context bar">
        <Bar name="Assembled: prompt-injection, turn 3" cwa={injectionTurn.cwa} />
        <Bar
          name="Slot selection: press a segment to select its slot, press it again to clear"
          cwa={compressedTurn.cwa}
          interactive
        />
        <Bar name="Refused: overflow, turn 4" cwa={refusedTurn.cwa} />
        <Bar
          name="All eleven slots (sample: placement and included rows replaced)"
          cwa={elevenSlots(injectionTurn)}
        />
        <Bar name="Hero size" cwa={injectionTurn.cwa} size="hero" />
        <Bar name="Share-image size" cwa={injectionTurn.cwa} size="share" />
      </Section>

      <div className={styles.columns}>
        <Section id="item-row" title="Item row">
          <div className={styles.list}>
            {plain ? (
              <>
                <State name="Included">
                  <ItemRow kind="included" entry={plain} />
                </State>
                <State name="Selected: shows the eligibility line">
                  <ItemRow kind="included" entry={plain} selected />
                </State>
                <State name="Still, on a page without scripts">
                  <ItemRow kind="included" entry={plain} still />
                </State>
              </>
            ) : null}
            {compressed ? (
              <State name="Compressed">
                <ItemRow kind="included" entry={compressed} />
              </State>
            ) : null}
            {annotated ? (
              <State name="Annotated">
                <ItemRow kind="included" entry={annotated} />
              </State>
            ) : null}
            {excludedWithCandidate ? (
              <State name="Excluded">
                <ItemRow kind="excluded" entry={excludedWithCandidate} />
              </State>
            ) : null}
            {excludedAlone ? (
              <State name="Excluded, no candidate">
                <ItemRow kind="excluded" entry={excludedAlone} />
              </State>
            ) : null}
            {offered[0] ? (
              <State name="Not rendered: a candidate of a refused turn">
                <ItemRow kind="offered" candidate={offered[0]} />
              </State>
            ) : null}
          </div>
        </Section>

        <div className={styles.stack}>
          <Section id="badges" title="Status badge, authority pill, tags">
            <div className={styles.inline}>
              <StatusBadge status="included" />
              <StatusBadge status="compressed" />
              <StatusBadge status="excluded" />
              <StatusBadge status="verified" />
              <StatusBadge status="mismatch" />
            </div>
            <div className={styles.inline}>
              {authorityValues.map((value) => (
                <AuthorityPill key={value} authority={value} />
              ))}
            </div>
            <div className={styles.inline}>
              <InjectionTag />
              <StagedChip />
              <MonoTag>{refusedTurn.cwa.trace.refused.reason}</MonoTag>
            </div>
          </Section>

          <Section id="hashes" title="Hash pill and language chip">
            <div className={styles.row}>
              <State name="Idle">
                <HashPill hash={hash} />
              </State>
              <State name="Verifying">
                <HashPill hash={hash} state="verifying" />
              </State>
              <State name="Verified">
                <HashPill hash={hash} state="verified" />
              </State>
            </div>
            <div className={styles.row}>
              <State name="Idle">
                <LanguageChip short="PY" hash={hash} state="idle" />
              </State>
              <State name="Checking">
                <LanguageChip short="TS" hash={hash} state="checking" />
              </State>
              <State name="Match">
                <LanguageChip short="RS" hash={hash} state="match" source="recomputed" />
              </State>
              <State name="Mismatch">
                <LanguageChip short="GO" hash={reversed(hash)} state="mismatch" />
              </State>
              <State name="Refused">
                <LanguageChip
                  short="PY"
                  hash={null}
                  state="refused"
                  refusedReason={refusedTurn.cwa.trace.refused.reason}
                />
              </State>
            </div>
          </Section>
        </div>
      </div>

      <div className={styles.columns}>
        <Section id="groups" title="Slot group and excluded group">
          <State name="overflow, turn 2: groups open by the default rule">
            <CwaPane turn={compressedTurn} />
          </State>
        </Section>
        <Section id="groups-open" title="Slot groups, nothing notable">
          <State name="overflow, turn 1: every group open">
            <CwaPane turn={turnOf(overflow, 1)} />
          </State>
        </Section>
      </div>

      <Section id="verify" title="Verify strip">
        {verifySamples(injection, injectionTurn, overflow, refusedTurn).map(
          ({ name, ...sample }) => (
            <State key={name} name={name}>
              <div className={cx(styles.frame, styles.canvas)}>
                <VerifyStrip {...sample} />
              </div>
            </State>
          ),
        )}
      </Section>

      <Section id="timeline" title="Timeline">
        {FIXTURE_IDS.map((id) => (
          <TimelineDemo key={id} run={fixtures[id]} name={id} />
        ))}
        <State name="Ten turns (sample: the turns of one fixture repeated): the row scrolls sideways">
          <div className={cx(styles.frame, styles.canvas)}>
            <Timeline
              turns={tenTurns(overflow)}
              current={6}
              onSelect={() => {}}
              payoff={overflow.scenario.payoff}
            />
          </div>
        </State>
      </Section>

      <div className={styles.columns}>
        <Section id="diff" title="Diff pane">
          {replayTurn.pi.replay ? (
            <DiffPane
              heading={`Compared with: ${replayTurn.pi.replay.against}`}
              lines={replayTurn.pi.replay.diff}
            />
          ) : null}
        </Section>

        <Section id="buttons" title="Buttons, mode toggle, transport">
          <div className={styles.inline}>
            <LinkButton variant="primary" href="#buttons">
              Run a scenario
            </LinkButton>
            <LinkButton href="#buttons">Read the spec</LinkButton>
            <Button variant="inverse" icon="shield-check">
              Verify replay
            </Button>
            <Button variant="icon" icon="next" aria-label="Next turn" />
            <Button variant="ghost" icon="chevron" aria-label="Collapse inspector" />
            <Button disabled>Disabled</Button>
          </div>
          <div className={cx(styles.inline, styles.tooltipRoom)}>
            <ModeToggle />
            <ModeToggle compact />
            <Tooltip text="Shown on hover after 300 ms and on focus at once. Escape hides it.">
              <Button>Tooltip</Button>
            </Tooltip>
          </div>
          <TransportDemo />
        </Section>
      </div>

      <div className={styles.columns}>
        <Section id="pi" title="Pi block, compaction divider, warning banner">
          {warning ? <WarningBanner text={warning} /> : null}
          <PiGroupHeading group="system" />
          {systemBlock ? (
            <>
              <State name="Default, Trace tab">
                <PiBlock role={systemBlock.role} text={systemBlock.text} note="Reason: Unknown" />
              </State>
              <State name="Default, Prompt tab">
                <PiBlock role={systemBlock.role} text={systemBlock.text} />
              </State>
            </>
          ) : null}
          {changedBlock ? (
            <State name="Changed on replay">
              <PiBlock
                role={changedBlock.role}
                text={changedBlock.text}
                note={changedBlock.note}
                tone="changed"
              />
            </State>
          ) : null}
          <PiGroupHeading group="messages" />
          {compaction ? <CompactionDivider text={compaction.text} /> : null}
          <PiGroupHeading group="tool_results" />
          {annotatedBlock && annotation ? (
            <State name="Holds an annotated range">
              <PiBlock
                role={annotatedBlock.role}
                text={annotatedBlock.text}
                note={annotation.note}
                tone="injection"
                ranges={
                  annotation.start === undefined || annotation.end === undefined
                    ? []
                    : [{ start: annotation.start, end: annotation.end }]
                }
              />
            </State>
          ) : null}
          {longBlock ? (
            <State name="A body over 40 lines">
              <PiBlock role={longBlock.role} text={longBlock.text} />
            </State>
          ) : null}
        </Section>

        <div className={styles.stack}>
          <Section id="replies" title="Model reply card">
            {reply ? (
              <State name="follows_injection">
                <ModelReplyCard output={reply} />
              </State>
            ) : null}
            {cwaReply ? (
              <>
                <State name="on_task">
                  <ModelReplyCard output={cwaReply} />
                </State>
                <State name="neutral, recorded (sample: verdict and provenance changed)">
                  <ModelReplyCard
                    output={{ ...cwaReply, verdict: "neutral", provenance: "recorded" }}
                  />
                </State>
              </>
            ) : null}
          </Section>

          <Section id="payload" title="Payload block">
            {payload?.text === undefined ? null : (
              <>
                <State name="Structured renderer, with the Raw checkbox">
                  <PayloadBlock
                    text={payload.text}
                    renderer={injectionTurn.cwa.trace.context.renderer}
                    bytes={payload.bytes}
                  />
                </State>
                <State name="As on the receipt: inside a disclosure">
                  <PayloadBlock
                    text={payload.text}
                    renderer={injectionTurn.cwa.trace.context.renderer}
                    bytes={payload.bytes}
                    collapsible
                  />
                </State>
                <State name="Any other renderer (sample: renderer name changed): one block">
                  <PayloadBlock text={payload.text} renderer="other/v1" bytes={payload.bytes} />
                </State>
              </>
            )}
          </Section>
        </div>
      </div>

      <div className={styles.columns}>
        <Section id="refusal" title="Refusal panel">
          <State name="overflow, turn 4">
            <RefusalPanel
              reason={refusedTurn.cwa.trace.refused.reason}
              recoveryAction={refusedTurn.cwa.trace.recovery?.action}
            />
          </State>
          <ExcludedGroup
            label="Offered, not rendered"
            items={offered.length}
            open={offeredOpen}
            onToggle={() => setOfferedOpen((now) => !now)}
          >
            {offered.map((candidate) => (
              <ItemRow key={candidate.id} kind="offered" candidate={candidate} />
            ))}
          </ExcludedGroup>
        </Section>
        <Section id="refusal-codes" title="Refusal panel, other codes">
          {refusalVariants.map(({ reason, recoveryAction }) => (
            <State
              key={`${reason}/${recoveryAction}`}
              name={`Sample: ${[reason, recoveryAction].filter(Boolean).join(", ")}`}
            >
              <RefusalPanel reason={reason} recoveryAction={recoveryAction} />
            </State>
          ))}
        </Section>
      </div>

      <Section id="inspector" title="Inspector">
        <div className={styles.inspectors}>
          <InspectorDemo name="Nothing selected" turn={injectionTurn} itemId={null} />
          {annotated ? (
            <InspectorDemo
              name="Included item"
              turn={injectionTurn}
              itemId={annotated.row.item_id}
            />
          ) : null}
          {compressed ? (
            <InspectorDemo
              name="Compressed item"
              turn={compressedTurn}
              itemId={compressed.row.item_id}
            />
          ) : null}
          {excludedWithCandidate ? (
            <InspectorDemo
              name="Excluded item"
              turn={compressedTurn}
              itemId={excludedWithCandidate.row.item_id}
            />
          ) : null}
          <State name="Collapsed">
            <div className={styles.inspectorFrame}>
              <Inspector
                turn={injectionTurn}
                itemId={null}
                collapsed
                onToggleCollapsed={() => {}}
              />
            </div>
          </State>
        </div>
      </Section>

      <Section id="tabs" title="Tabs">
        <TabsDemo />
      </Section>

      <Section id="resizer" title="Pane resizer">
        <ResizerDemo />
      </Section>

      <Section id="kill" title="Kill button and kill overlay">
        <KillDemo run={crash} />
      </Section>

      <Section id="scenarios" title="Scenario card">
        <div className={styles.thirds}>
          {FIXTURE_IDS.map((id) => {
            const { scenario, turns } = fixtures[id];
            return (
              <ScenarioCard
                key={id}
                title={scenario.title}
                summary={scenario.summary}
                payoff={scenario.payoff}
                turns={turns.length}
                estimatedSeconds={scenario.estimatedSeconds}
                marker={scenarioMarker(fixtures[id])}
                href={runPath(scenario.id)}
              />
            );
          })}
        </div>
      </Section>

      <Section id="landing" title="Wordmark, breadcrumb, honesty strip, claim card, step card">
        <div className={styles.inline}>
          <Wordmark />
          <Breadcrumb place={injection.scenario.title} />
        </div>
        <div className={styles.frame}>
          <HonestyStrip />
        </div>
        <div className={styles.thirds}>
          <ClaimCard
            title="Claim card"
            line="A section heading, one muted line, and a small proof."
            proof={`sha256 ${truncateHash(hash)} · ${formatNumber(payload?.bytes ?? 0)} bytes`}
          />
          <StepCard
            step="01"
            title="Step card"
            text="A step number, a title, and a muted paragraph."
          />
        </div>
      </Section>

      <div className={styles.thirds}>
        <Section id="loading" title="Loading">
          <ProgressBar label="Loading run file" value={0.62} />
          <Skeleton />
        </Section>
        <Section id="invalid" title="Invalid run file">
          {versionError.ok ? null : <ErrorPanel error={versionError.error} />}
        </Section>
        <Section id="mismatch" title="Verify, mismatch">
          <div className={styles.inline}>
            {injection.assemblers.map(({ id, short }) => (
              <LanguageChip
                key={id}
                short={short}
                hash={mismatched[id]?.hash ?? null}
                state={mismatched[id]?.hash === reference ? "match" : "mismatch"}
              />
            ))}
          </div>
          <p className={styles.muted}>
            Sample: the last hash is the recorded one reversed. A recorded run never shows this
            state.
          </p>
        </Section>
      </div>

      <Section id="trace-table" title="Trace table">
        <State name="prompt-injection, turn 3">
          <TraceTable turn={injectionTurn} />
        </State>
        <State name="overflow, turn 2: a compressed row and excluded rows">
          <TraceTable turn={compressedTurn} />
        </State>
      </Section>

      <Section id="hash-table" title="Hash table">
        <State name="prompt-injection, turn 3">
          <HashTable
            assemblers={injection.assemblers}
            results={injectionTurn.cwa.assemblerResults}
            reference={reference}
          />
        </State>
        <State name="Mismatch (sample: the last hash is the recorded one reversed)">
          <HashTable
            assemblers={injection.assemblers}
            results={mismatched as Turn["cwa"]["assemblerResults"]}
            reference={reference}
          />
        </State>
      </Section>
    </main>
  );
}
