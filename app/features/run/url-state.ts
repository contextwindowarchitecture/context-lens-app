// The run view's address: ?turn=3&tab=diff&item=obs:call_2. Unknown values fall back to defaults.
import type { RunFile } from "../../lib/runfile/types";
import { DEFAULT_TAB, selectableIds, TABS, type Tab, turnBounds, type UrlState } from "./reducer";

/** Reads the three parameters. A turn the file lacks, an unknown tab or an unknown item is ignored. */
export function parseUrlState(search: URLSearchParams, run: RunFile): UrlState {
  const { first } = turnBounds(run);
  const wanted = search.get("turn");
  const turn =
    (wanted !== null && /^\d{1,6}$/.test(wanted)
      ? run.turns.find((candidate) => candidate.index === Number(wanted))
      : undefined) ?? first;

  const tabParameter = search.get("tab");
  const tab = TABS.find((candidate) => candidate === tabParameter) ?? DEFAULT_TAB;

  const itemParameter = search.get("item");
  const item =
    itemParameter !== null && selectableIds(turn).has(itemParameter) ? itemParameter : null;
  return { turn: turn.index, tab, item };
}

/** The query string for a state, with defaults left out: "" or "?turn=3&tab=diff&item=…". */
export function urlSearch(
  state: { turn: number; tab: Tab; selectedItemId: string | null },
  run: RunFile,
): string {
  const search = new URLSearchParams();
  if (state.turn !== turnBounds(run).first.index) search.set("turn", String(state.turn));
  if (state.tab !== DEFAULT_TAB) search.set("tab", state.tab);
  if (state.selectedItemId !== null) search.set("item", state.selectedItemId);
  const text = search.toString();
  return text === "" ? "" : `?${text}`;
}
