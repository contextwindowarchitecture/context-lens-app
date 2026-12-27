// The run view: a full-height shell in which only the two panes and the inspector scroll.
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { Button } from "../../components/Button";
import { StagedChip } from "../../components/badges";
import { ContextBar } from "../../components/ContextBar";
import { ProgressBar, Skeleton, Wordmark } from "../../components/cards";
import { cx } from "../../components/cx";
import { Inspector } from "../../components/Inspector";
import { KillButton, KillOverlay } from "../../components/Kill";
import { ModeToggle } from "../../components/ModeToggle";
import { PaneResizer } from "../../components/PaneResizer";
import { ErrorPanel } from "../../components/panels";
import { SlotLegend } from "../../components/SlotLegend";
import { panelId, Tabs, tabId } from "../../components/Tabs";
import { Timeline } from "../../components/Timeline";
import { Transport } from "../../components/Transport";
import { tokenPx } from "../../components/token-value";
import { VerifyStrip } from "../../components/VerifyStrip";
import { receiptPath, SCENARIOS_PATH } from "../../lib/paths";
import type { LoadError } from "../../lib/runfile/load";
import type { RunFile } from "../../lib/runfile/types";
import { chips, hashPillState, statusLine } from "../verify/status";
import {
  barSegments,
  firstIncludedIn,
  killEnabled,
  markerLabel,
  markerPosition,
  readout,
  slotOfSelection,
  verifyAvailable,
} from "./derive";
import { usePayloadText, usePlayer, useShortcuts, useUrlState, useVerification } from "./hooks";
import { CwaPaneBody, PiPaneBody } from "./panes";
import { initialState, runViewReducer, type Tab, turnBounds } from "./reducer";
import styles from "./run-view.module.css";
import { parseUrlState, urlSearch } from "./url-state";

/** The top bar: the wordmark, the scenario's title as the page heading, then the controls. */
function TopBar({
  title,
  staged,
  children,
}: {
  title: string;
  staged?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className={styles.topBar}>
      <div className={styles.crumb}>
        <Wordmark href={SCENARIOS_PATH} />
        <span className={styles.slash} aria-hidden="true">
          /
        </span>
        <h1 className={styles.title}>{title}</h1>
        {staged ? <StagedChip /> : null}
      </div>
      <div className={styles.controls}>{children}</div>
    </header>
  );
}

/** One pane: a heading with a caption, then a body that scrolls. */
function Pane({
  title,
  caption,
  bodyClass,
  bodyRef,
  children,
}: {
  title: string;
  caption: string;
  bodyClass: string | undefined;
  bodyRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={styles.pane} aria-labelledby={id}>
      <div className={styles.paneHead}>
        <h2 className={styles.paneTitle} id={id}>
          {title}
        </h2>
        <span className={styles.caption}>{caption}</span>
      </div>
      {/* The body scrolls, so the keyboard must reach it. */}
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls */}
      <div
        ref={bodyRef}
        className={cx(styles.paneBody, bodyClass)}
        role="group"
        aria-label={`${title} pane content`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs keyboard focus
        tabIndex={0}
      >
        {children}
      </div>
    </section>
  );
}

const SHORTCUTS = [
  ["Left arrow, Right arrow", "Previous turn, next turn"],
  ["Space", "Play or pause"],
  ["V", "Verify replay"],
  ["Escape", "Clear the selection"],
] as const;

/** The "?" button at the right end of the dock, and the list of shortcuts it opens. */
function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (
        event instanceof KeyboardEvent
          ? event.key === "Escape"
          : !box.current?.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", close);
    window.addEventListener("pointerdown", close);
    return () => {
      window.removeEventListener("keydown", close);
      window.removeEventListener("pointerdown", close);
    };
  }, [open]);

  return (
    <div ref={box} className={styles.help}>
      <Button
        variant="icon"
        aria-label="Keyboard shortcuts"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((now) => !now)}
      >
        ?
      </Button>
      <div id={id} className={styles.helpPanel} hidden={!open}>
        <h2 className={styles.helpTitle}>Keyboard shortcuts</h2>
        <dl className={styles.shortcuts}>
          {SHORTCUTS.map(([keys, action]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/**
 * The two panes with the handle between them. The left pane's width is a custom property set
 * from an effect; until the handle moves, the panes share the width equally.
 */
function Panes({
  left,
  right,
  base,
  tab,
}: {
  left: ReactNode;
  right: ReactNode;
  base: string;
  tab: Tab;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [total, setTotal] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setTotal(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const handle = tokenPx("--cl-size-pane-resizer", 9);
  const space = Math.max(total - handle, 0);
  const min = Math.min(tokenPx("--cl-size-pane-min", 320), space / 2);
  const max = space - min;
  const width = chosen === null ? space / 2 : Math.min(Math.max(chosen, min), max);

  useEffect(() => {
    if (chosen !== null) box.current?.style.setProperty("--pane-left", `${width}px`);
  }, [chosen, width]);

  return (
    <div
      ref={box}
      className={cx(styles.panes, chosen !== null && styles.sized)}
      role="tabpanel"
      id={panelId(base, tab)}
      aria-labelledby={tabId(base, tab)}
    >
      {left}
      <PaneResizer
        value={width}
        min={min}
        max={max}
        onResize={setChosen}
        onReset={() => setChosen(null)}
        label="Pi and CWA panes"
      />
      {right}
    </div>
  );
}

/** The run view of one loaded run file. */
export function RunView({ run, runUrl }: { run: RunFile; runUrl: string }) {
  const reduce = useMemo(() => runViewReducer(run), [run]);
  const [state, dispatch] = useReducer(reduce, undefined, () =>
    initialState(parseUrlState(new URLSearchParams(window.location.search), run), {
      inspectorOpen: window.innerWidth >= tokenPx("--cl-size-breakpoint-wide", 1280),
    }),
  );
  const { first, last } = turnBounds(run);
  const turn = run.turns.find((candidate) => candidate.index === state.turn) ?? first;
  const { snapshot, trace } = turn.cwa;

  useUrlState(run, state, dispatch);
  usePlayer(state.playing, state.speed, dispatch);
  useVerification(run, runUrl, turn, state, dispatch);
  useShortcuts(dispatch);
  const payload = usePayloadText(turn, runUrl);

  const base = useId();
  const cwaBody = useRef<HTMLDivElement>(null);
  const segments = barSegments(snapshot, trace);
  const refused = trace.refused.bool;
  const fault = run.faults.find(
    (candidate) => candidate.kind === "kill" && candidate.afterTurn === turn.index,
  );

  // Bring the selected row into view by scrolling its pane, never the page.
  const { selectedItemId } = state;
  useEffect(() => {
    const body = cwaBody.current;
    const row = selectedItemId === null ? null : body?.querySelector('[aria-pressed="true"]');
    if (!body || !row) return;
    const bounds = body.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (rect.top < bounds.top) body.scrollTop -= bounds.top - rect.top;
    else if (rect.bottom > bounds.bottom) body.scrollTop += rect.bottom - bounds.bottom;
  }, [selectedItemId]);

  const diffSearch = urlSearch({ ...state, tab: "diff" }, run);

  return (
    <div className={styles.shell}>
      <TopBar title={run.scenario.title} staged={run.scenario.staged}>
        <ModeToggle compact />
        <Transport
          playing={state.playing}
          speed={state.speed}
          canPrevious={turn.index !== first.index}
          canNext={turn.index !== last.index}
          onPrevious={() => dispatch({ type: "turn/step", delta: -1 })}
          onPlayPause={() => dispatch({ type: "play/toggle" })}
          onNext={() => dispatch({ type: "turn/step", delta: 1 })}
          onSpeed={(speed) => dispatch({ type: "speed/set", speed })}
        />
        <KillButton
          enabled={killEnabled(run, turn.index, state.killed)}
          onKill={() => dispatch({ type: "kill" })}
        />
      </TopBar>

      <section className={styles.band} aria-label="Context window">
        <div className={styles.bandHead}>
          <p className={styles.turnLine}>
            <span className={styles.turnLabel}>
              Turn {turn.index} of {run.turns.length}
            </span>
            <span className={styles.turnTitle}>{turn.title}</span>
          </p>
          <p className={cx(styles.readout, refused && styles.refusedReadout)}>{readout(trace)}</p>
        </div>
        <ContextBar
          segments={segments}
          marker={markerPosition(trace)}
          readout={readout(trace)}
          selectedSlot={slotOfSelection(trace, state.selectedItemId)}
          onSelectSlot={(slot) => {
            const id = firstIncludedIn(trace, slot);
            if (id !== undefined) dispatch({ type: "item/select", id });
          }}
        />
        <SlotLegend segments={segments} markerLabel={markerLabel(trace)} />
      </section>

      <div className={styles.middle}>
        <main className={styles.workspace} inert={state.killed}>
          <div className={styles.tabsRow}>
            <Tabs
              base={base}
              selected={state.tab}
              onSelect={(tab) => dispatch({ type: "tab/set", tab: tab as Tab })}
            />
          </div>
          <Panes
            base={base}
            tab={state.tab}
            left={
              <Pane title="Pi" caption="The request Pi sent to the model" bodyClass={styles.piBody}>
                <PiPaneBody turn={turn} tab={state.tab} />
              </Pane>
            }
            right={
              <Pane
                title="CWA"
                caption="Items by slot, each with the assembler's decision"
                bodyClass={styles.cwaBody}
                bodyRef={cwaBody}
              >
                <CwaPaneBody
                  run={run}
                  turn={turn}
                  state={state}
                  dispatch={dispatch}
                  payload={payload}
                />
              </Pane>
            }
          />
        </main>
        <aside className={styles.inspector} aria-label="Inspector" inert={state.killed}>
          <Inspector
            turn={turn}
            itemId={state.selectedItemId}
            collapsed={!state.inspectorOpen}
            onToggleCollapsed={() => dispatch({ type: "inspector/toggle" })}
          />
        </aside>
        {state.killed && fault ? (
          <KillOverlay
            point={fault.point}
            snapshotDigest={trace.context.snapshot_digest}
            onRestart={() => dispatch({ type: "restart" })}
          />
        ) : null}
      </div>

      <footer className={styles.dock}>
        <div className={styles.timelineRow}>
          <Timeline
            turns={run.turns}
            current={turn.index}
            onSelect={(index) => dispatch({ type: "turn/select", turn: index })}
            payoff={run.scenario.payoff}
          />
        </div>
        <div className={styles.verifyRow}>
          <VerifyStrip
            chips={chips(run, turn, state.verify)}
            status={statusLine(run, turn, state.verify)}
            verifyDisabled={
              state.killed || state.verify.phase === "running" || !verifyAvailable(trace)
            }
            onVerify={() => dispatch({ type: "verify/start" })}
            payloadHash={turn.cwa.payload?.sha256 ?? null}
            hashState={hashPillState(state.verify)}
            receiptHref={receiptPath(run.scenario.id, turn.index)}
            {...(state.verify.phase === "mismatch"
              ? {
                  diffHref: diffSearch === "" ? "?tab=diff" : diffSearch,
                  onOpenDiff: () => dispatch({ type: "tab/set", tab: "diff" }),
                }
              : {})}
          />
          <ShortcutHelp />
        </div>
      </footer>
    </div>
  );
}

/** The shell while the run file downloads: a progress bar in the context band, placeholders in the panes. */
export function RunViewLoading({ title, progress }: { title: string; progress: number | null }) {
  return (
    <div className={styles.shell}>
      <TopBar title={title} />
      <section className={styles.band} aria-label="Context window">
        <ProgressBar label="Loading run file" value={progress} />
      </section>
      <main className={styles.middle} aria-busy="true">
        <div className={cx(styles.workspace, styles.loadingPanes)}>
          <div className={cx(styles.paneBody, styles.piBody)}>
            <Skeleton rows={5} />
          </div>
          <div className={cx(styles.paneBody, styles.cwaBody)}>
            <Skeleton rows={5} />
          </div>
        </div>
      </main>
    </div>
  );
}

/** The run file was fetched but cannot be shown: the error names the field that failed. */
export function RunViewInvalid({
  title,
  error,
  onReload,
}: {
  title: string;
  error: LoadError;
  onReload: () => void;
}) {
  return (
    <div className={styles.shell}>
      <TopBar title={title} />
      <main className={styles.message}>
        <ErrorPanel error={error} />
        <div>
          <Button variant="secondary" onClick={onReload}>
            Load the file again
          </Button>
        </div>
      </main>
    </div>
  );
}

/**
 * Shown in place of the run view on a window narrower than `--cl-size-breakpoint-narrow`. Links to
 * the receipt of the turn the address names, which is a static page that fits a narrow screen.
 */
export function RunViewNarrow({ run }: { run: RunFile }) {
  const { turn } = parseUrlState(new URLSearchParams(window.location.search), run);
  return (
    <div className={styles.shell}>
      <TopBar title={run.scenario.title} staged={run.scenario.staged} />
      <main className={styles.message}>
        <p>
          The run view needs a wider screen.{" "}
          <a href={receiptPath(run.scenario.id, turn)}>Open the receipt for this turn instead.</a>
        </p>
      </main>
    </div>
  );
}

/** No run file has this scenario id. */
export function RunViewNotFound() {
  return (
    <div className={styles.shell}>
      <TopBar title="Scenario not found" />
      <main className={styles.message}>
        <p>No scenario has this id.</p>
        <p>
          <a href={SCENARIOS_PATH}>Choose a scenario</a>
        </p>
      </main>
    </div>
  );
}
