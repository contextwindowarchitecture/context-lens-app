// The run view's state and its transitions. Pure: no React, no clock, no browser.
import type { RunFile, Turn } from "../../lib/runfile/types";
import { IDLE, type VerifyState } from "../verify/verify";
import { candidates, killEnabled, verifyAvailable } from "./derive";

export const TABS = ["prompt", "trace", "diff"] as const;
export type Tab = (typeof TABS)[number];
export const DEFAULT_TAB: Tab = "trace";

export const SPEEDS = [0.5, 1, 2] as const;
export type Speed = (typeof SPEEDS)[number];

export interface RunViewState {
  /** The `index` of the turn on screen. */
  readonly turn: number;
  readonly tab: Tab;
  readonly selectedItemId: string | null;
  /** Slot groups opened or closed by hand, by slot id. Cleared when the turn changes. */
  readonly groupOverrides: Readonly<Record<string, boolean>>;
  readonly excludedOpen: boolean;
  readonly inspectorOpen: boolean;
  readonly playing: boolean;
  readonly speed: Speed;
  readonly verify: VerifyState;
  /** Counts verifications started. A result is accepted only for the latest one. */
  readonly verifyRequest: number;
  /** The kill overlay is open. */
  readonly killed: boolean;
  /**
   * How the address bar takes the latest change: a turn the user chose adds a history entry, so
   * Back steps through those turns; everything else replaces the current entry.
   */
  readonly history: "push" | "replace";
}

export type RunViewAction =
  /** A timeline button, or any other direct choice of a turn. */
  | { type: "turn/select"; turn: number }
  /** Previous or next. Clamps at the first and last turn. */
  | { type: "turn/step"; delta: -1 | 1 }
  /** One beat of the playback timer. */
  | { type: "tick" }
  | { type: "play/toggle" }
  | { type: "speed/set"; speed: Speed }
  | { type: "tab/set"; tab: Tab }
  /** A click on an item row: selects it, or clears the selection when it is the selected one. */
  | { type: "item/toggle"; id: string }
  /** Selects an item, or clears the selection with null. */
  | { type: "item/select"; id: string | null }
  | { type: "group/toggle"; slot: string; open: boolean }
  | { type: "excluded/toggle" }
  | { type: "inspector/toggle" }
  | { type: "verify/start" }
  | { type: "verify/state"; request: number; state: VerifyState }
  | { type: "kill" }
  | { type: "restart" }
  /** The address changed through Back or Forward. */
  | { type: "url/sync"; turn: number; tab: Tab; item: string | null };

export interface UrlState {
  turn: number;
  tab: Tab;
  item: string | null;
}

const turnAt = (run: RunFile, index: number): Turn | undefined =>
  run.turns.find((turn) => turn.index === index);

/** The first and last turn. The schema requires at least one turn. */
export function turnBounds(run: RunFile): { first: Turn; last: Turn } {
  const first = run.turns[0];
  const last = run.turns[run.turns.length - 1];
  if (!first || !last) throw new Error("a run file has at least one turn");
  return { first, last };
}

/** The ids an item selection may hold on this turn: every candidate and every excluded row. */
export function selectableIds(turn: Turn): Set<string> {
  return new Set([
    ...candidates(turn.cwa.snapshot).keys(),
    ...turn.cwa.trace.excluded.map((row) => row.item_id),
  ]);
}

export function initialState(url: UrlState, options: { inspectorOpen: boolean }): RunViewState {
  return {
    turn: url.turn,
    tab: url.tab,
    selectedItemId: url.item,
    groupOverrides: {},
    excludedOpen: true,
    inspectorOpen: options.inspectorOpen,
    playing: false,
    speed: 1,
    verify: IDLE,
    verifyRequest: 0,
    killed: false,
    history: "replace",
  };
}

/** What any change of turn resets. Tab, inspector, excluded group and speed are kept. */
function enter(state: RunViewState, turn: number): RunViewState {
  return {
    ...state,
    turn,
    selectedItemId: null,
    groupOverrides: {},
    verify: IDLE,
    killed: false,
  };
}

/** Starts a verification of the turn on screen, where it has a payload. */
function startVerify(run: RunFile, state: RunViewState): RunViewState {
  const turn = turnAt(run, state.turn);
  if (!turn || !verifyAvailable(turn.cwa.trace) || state.verify.phase === "running") return state;
  return {
    ...state,
    verify: { ...IDLE, phase: "running", current: { kind: "payload" } },
    verifyRequest: state.verifyRequest + 1,
  };
}

/** The reducer for one run file. Returns the same object when an action changes nothing. */
export function runViewReducer(run: RunFile) {
  const bounds = turnBounds(run);
  const first = bounds.first.index;
  const last = bounds.last.index;
  const position = (index: number) => run.turns.findIndex((turn) => turn.index === index);
  const hasKillFault = (index: number) =>
    run.faults.some((fault) => fault.kind === "kill" && fault.afterTurn === index);

  return function reduce(state: RunViewState, action: RunViewAction): RunViewState {
    switch (action.type) {
      case "turn/select": {
        if (!turnAt(run, action.turn)) return state;
        // Choosing the turn on screen still stops playback and closes the overlay.
        if (action.turn === state.turn) {
          return state.playing || state.killed
            ? { ...state, playing: false, killed: false, history: "replace" }
            : state;
        }
        return { ...enter(state, action.turn), playing: false, history: "push" };
      }
      case "turn/step": {
        const next = run.turns[position(state.turn) + action.delta];
        if (!next) return state;
        return { ...enter(state, next.index), history: "push" };
      }
      case "tick": {
        if (!state.playing) return state;
        const next = run.turns[position(state.turn) + 1];
        if (!next) return { ...state, playing: false, history: "replace" };
        // Playback stops by itself at the last turn, and at a turn a kill fault follows.
        const playing = next.index !== last && !hasKillFault(next.index);
        return { ...enter(state, next.index), playing, history: "replace" };
      }
      case "play/toggle": {
        if (state.playing) return { ...state, playing: false, history: "replace" };
        if (first === last) return state;
        // Play on the last turn starts again from the first.
        if (state.turn === last) return { ...enter(state, first), playing: true, history: "push" };
        return { ...state, playing: true, killed: false, history: "replace" };
      }
      case "speed/set":
        return action.speed === state.speed ? state : { ...state, speed: action.speed };
      case "tab/set":
        return action.tab === state.tab ? state : { ...state, tab: action.tab, history: "replace" };
      case "item/toggle":
      case "item/select": {
        const id =
          action.type === "item/toggle" && action.id === state.selectedItemId ? null : action.id;
        if (id === state.selectedItemId) return state;
        return { ...state, selectedItemId: id, history: "replace" };
      }
      case "group/toggle":
        return {
          ...state,
          groupOverrides: { ...state.groupOverrides, [action.slot]: action.open },
        };
      case "excluded/toggle":
        return { ...state, excludedOpen: !state.excludedOpen };
      case "inspector/toggle":
        return { ...state, inspectorOpen: !state.inspectorOpen };
      case "verify/start":
        return state.killed ? state : startVerify(run, state);
      case "verify/state":
        if (action.request !== state.verifyRequest || state.verify.phase !== "running") {
          return state;
        }
        return { ...state, verify: action.state };
      case "kill":
        if (!killEnabled(run, state.turn, state.killed)) return state;
        return { ...state, playing: false, killed: true, history: "replace" };
      case "restart": {
        if (!state.killed) return state;
        const fault = run.faults.find(
          (candidate) => candidate.kind === "kill" && candidate.afterTurn === state.turn,
        );
        if (!fault || !turnAt(run, fault.resumeTurn)) return { ...state, killed: false };
        return startVerify(run, { ...enter(state, fault.resumeTurn), history: "push" });
      }
      case "url/sync": {
        const moved = action.turn !== state.turn && turnAt(run, action.turn) !== undefined;
        const base = moved ? { ...enter(state, action.turn), playing: false } : state;
        if (!moved && action.tab === state.tab && action.item === state.selectedItemId) {
          return state;
        }
        return { ...base, tab: action.tab, selectedItemId: action.item, history: "replace" };
      }
    }
  };
}
