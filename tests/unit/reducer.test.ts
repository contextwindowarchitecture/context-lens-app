import { describe, expect, it } from "vitest";
import {
  initialState,
  type RunViewAction,
  type RunViewState,
  runViewReducer,
  selectableIds,
} from "../../app/features/run/reducer";
import { parseUrlState, urlSearch } from "../../app/features/run/url-state";
import { IDLE, type VerifyState } from "../../app/features/verify/verify";
import type { RunFile } from "../../app/lib/runfile/types";
import { loadFixture } from "./fixtures";

const injection = loadFixture("prompt-injection");
const overflow = loadFixture("overflow");
const crash = loadFixture("crash-resume");

function start(run: RunFile, search = "") {
  const reduce = runViewReducer(run);
  const state = initialState(parseUrlState(new URLSearchParams(search), run), {
    inspectorOpen: true,
  });
  const apply = (from: RunViewState, ...actions: RunViewAction[]) => actions.reduce(reduce, from);
  return { reduce, state, apply };
}

const verified: VerifyState = { ...IDLE, phase: "verified", payload: "match", reassembly: "match" };

describe("initial state", () => {
  it("starts on turn 1, the Trace tab, nothing selected, paused", () => {
    const { state } = start(injection);
    expect(state).toMatchObject({
      turn: 1,
      tab: "trace",
      selectedItemId: null,
      groupOverrides: {},
      excludedOpen: true,
      inspectorOpen: true,
      playing: false,
      speed: 1,
      verify: IDLE,
      killed: false,
    });
  });
});

describe("what a turn change resets", () => {
  const dirty = (run: RunFile) => {
    const { state, apply, reduce } = start(run, "turn=3&tab=diff");
    const selected = apply(
      state,
      { type: "item/select", id: "obs:call_2" },
      { type: "group/toggle", slot: "evidence.tool_results", open: false },
      { type: "excluded/toggle" },
      { type: "inspector/toggle" },
      { type: "speed/set", speed: 2 },
      { type: "verify/start" },
    );
    const done = reduce(selected, {
      type: "verify/state",
      request: selected.verifyRequest,
      state: verified,
    });
    return { done, apply };
  };

  it.each([
    ["a step", { type: "turn/step", delta: 1 }],
    ["a timeline choice", { type: "turn/select", turn: 4 }],
    ["Back or Forward", { type: "url/sync", turn: 4, tab: "diff", item: null }],
  ] as const)("by %s: selection, verification and group overrides; nothing else", (_, action) => {
    const { done, apply } = dirty(injection);
    expect(done).toMatchObject({ selectedItemId: "obs:call_2", verify: verified });
    const next = apply(done, action);
    expect(next).toMatchObject({
      turn: 4,
      selectedItemId: null,
      verify: IDLE,
      groupOverrides: {},
      killed: false,
      // Kept across turns.
      tab: "diff",
      excludedOpen: false,
      inspectorOpen: false,
      speed: 2,
    });
  });

  it("by a tick, which also keeps playing", () => {
    const { done, apply } = dirty(crash);
    const next = apply({ ...done, turn: 1 }, { type: "play/toggle" }, { type: "tick" });
    expect(next).toMatchObject({ turn: 2, playing: true, selectedItemId: null, verify: IDLE });
  });
});

describe("stepping", () => {
  it("clamps at the first and last turn and changes nothing there", () => {
    const { state, reduce } = start(injection);
    expect(reduce(state, { type: "turn/step", delta: -1 })).toBe(state);
    const last = reduce(state, { type: "turn/select", turn: 4 });
    expect(reduce(last, { type: "turn/step", delta: 1 })).toBe(last);
  });

  it("keeps the selection when the step does not change the turn", () => {
    const { state, apply, reduce } = start(injection);
    const selected = apply(state, { type: "item/select", id: "policy:system" });
    expect(reduce(selected, { type: "turn/step", delta: -1 }).selectedItemId).toBe("policy:system");
  });

  it("ignores a turn the file does not have", () => {
    const { state, reduce } = start(injection);
    expect(reduce(state, { type: "turn/select", turn: 9 })).toBe(state);
    expect(reduce(state, { type: "url/sync", turn: 9, tab: "trace", item: null })).toBe(state);
  });
});

describe("playback", () => {
  it("never starts by itself, advances one turn per tick, and stops at the last turn", () => {
    const { state, apply, reduce } = start(injection);
    expect(reduce(state, { type: "tick" })).toBe(state);
    const playing = apply(state, { type: "play/toggle" });
    expect(playing.playing).toBe(true);
    const turns = [1, 2, 3].reduce<RunViewState[]>((all) => {
      all.push(reduce(all[all.length - 1] ?? playing, { type: "tick" }));
      return all;
    }, []);
    expect(turns.map(({ turn, playing: p }) => [turn, p])).toEqual([
      [2, true],
      [3, true],
      [4, false],
    ]);
  });

  it("keeps playing when the speed changes", () => {
    const { state, apply } = start(injection);
    const next = apply(state, { type: "play/toggle" }, { type: "speed/set", speed: 0.5 });
    expect(next).toMatchObject({ playing: true, speed: 0.5 });
  });

  it("stops when a timeline turn is chosen, even the turn on screen", () => {
    const { state, apply } = start(injection);
    expect(apply(state, { type: "play/toggle" }, { type: "turn/select", turn: 3 })).toMatchObject({
      turn: 3,
      playing: false,
    });
    expect(apply(state, { type: "play/toggle" }, { type: "turn/select", turn: 1 })).toMatchObject({
      turn: 1,
      playing: false,
    });
  });

  it("pauses on arriving at the turn a kill fault follows, and goes on when asked", () => {
    const { state, apply } = start(crash, "turn=3");
    const arrived = apply(state, { type: "play/toggle" }, { type: "tick" });
    expect(arrived).toMatchObject({ turn: 4, playing: false });
    const resumed = apply(arrived, { type: "play/toggle" }, { type: "tick" });
    expect(resumed).toMatchObject({ turn: 5, playing: false });
  });

  it("starts again from the first turn when Play is pressed on the last", () => {
    const { state, apply } = start(injection, "turn=4");
    expect(apply(state, { type: "play/toggle" })).toMatchObject({ turn: 1, playing: true });
  });

  it("pauses", () => {
    const { state, apply } = start(injection);
    expect(apply(state, { type: "play/toggle" }, { type: "play/toggle" }).playing).toBe(false);
  });
});

describe("selection, tabs, groups", () => {
  it("toggles an item row and clears on request", () => {
    const { state, apply } = start(injection, "turn=3");
    const selected = apply(state, { type: "item/toggle", id: "obs:call_2" });
    expect(selected.selectedItemId).toBe("obs:call_2");
    expect(apply(selected, { type: "item/toggle", id: "obs:call_2" }).selectedItemId).toBeNull();
    expect(apply(selected, { type: "item/select", id: null }).selectedItemId).toBeNull();
    expect(apply(selected, { type: "item/toggle", id: "obs:call_1" }).selectedItemId).toBe(
      "obs:call_1",
    );
  });

  it("keeps selection and turn when the tab changes", () => {
    const { state, apply } = start(injection, "turn=3&item=obs:call_2");
    expect(apply(state, { type: "tab/set", tab: "prompt" })).toMatchObject({
      tab: "prompt",
      turn: 3,
      selectedItemId: "obs:call_2",
    });
  });

  it("records a group opened or closed by hand", () => {
    const { state, apply } = start(injection);
    const next = apply(
      state,
      { type: "group/toggle", slot: "state.task", open: false },
      { type: "group/toggle", slot: "interaction.history", open: true },
    );
    expect(next.groupOverrides).toEqual({ "state.task": false, "interaction.history": true });
  });
});

describe("verification", () => {
  it("starts on an assembled turn and takes results for the latest request only", () => {
    const { state, apply, reduce } = start(injection, "turn=3");
    const running = apply(state, { type: "verify/start" });
    expect(running.verify.phase).toBe("running");
    expect(reduce(running, { type: "verify/start" })).toBe(running);
    const stale = reduce(running, { type: "verify/state", request: 0, state: verified });
    expect(stale).toBe(running);
    const done = reduce(running, {
      type: "verify/state",
      request: running.verifyRequest,
      state: verified,
    });
    expect(done.verify).toBe(verified);
    // Pressing again runs it again.
    expect(apply(done, { type: "verify/start" }).verify.phase).toBe("running");
  });

  it("does nothing on a refused turn", () => {
    const { state, reduce } = start(overflow, "turn=4");
    expect(reduce(state, { type: "verify/start" })).toBe(state);
  });

  it("drops a result that arrives after the turn changed", () => {
    const { state, apply, reduce } = start(injection, "turn=3");
    const moved = apply(state, { type: "verify/start" }, { type: "turn/step", delta: 1 });
    expect(moved.verify).toBe(IDLE);
    expect(
      reduce(moved, { type: "verify/state", request: moved.verifyRequest, state: verified }),
    ).toBe(moved);
  });
});

describe("kill and restart", () => {
  it("offers Kill only on the fault's turn while the overlay is closed", () => {
    for (const turn of [1, 2, 3, 5]) {
      const { state, reduce } = start(crash, `turn=${turn}`);
      expect(reduce(state, { type: "kill" }), `turn ${turn}`).toBe(state);
    }
    const { state, reduce } = start(injection, "turn=4");
    expect(reduce(state, { type: "kill" })).toBe(state);
  });

  it("stops playback and opens the overlay; Restart resumes and verifies", () => {
    const { state, apply, reduce } = start(crash, "turn=4");
    const killed = apply(state, { type: "play/toggle" }, { type: "kill" });
    expect(killed).toMatchObject({ killed: true, playing: false, turn: 4 });
    expect(reduce(killed, { type: "kill" })).toBe(killed);
    expect(reduce(killed, { type: "verify/start" })).toBe(killed);
    const restarted = reduce(killed, { type: "restart" });
    expect(restarted).toMatchObject({ turn: 5, killed: false, selectedItemId: null });
    expect(restarted.verify.phase).toBe("running");
    expect(restarted.verifyRequest).toBe(killed.verifyRequest + 1);
  });

  it("closes the overlay when the turn changes", () => {
    const { state, apply } = start(crash, "turn=4");
    expect(apply(state, { type: "kill" }, { type: "turn/select", turn: 2 })).toMatchObject({
      turn: 2,
      killed: false,
    });
    expect(apply(state, { type: "kill" }, { type: "turn/select", turn: 4 }).killed).toBe(false);
  });

  it("ignores Restart while the overlay is closed", () => {
    const { state, reduce } = start(crash, "turn=4");
    expect(reduce(state, { type: "restart" })).toBe(state);
  });
});

describe("the address", () => {
  it("reads turn, tab and item, and ignores values the file does not have", () => {
    const read = (search: string) => parseUrlState(new URLSearchParams(search), injection);
    expect(read("")).toEqual({ turn: 1, tab: "trace", item: null });
    expect(read("turn=3&tab=diff&item=obs:call_2")).toEqual({
      turn: 3,
      tab: "diff",
      item: "obs:call_2",
    });
    expect(read("turn=9&tab=other&item=nope")).toEqual({ turn: 1, tab: "trace", item: null });
    expect(read("turn=3.5")).toMatchObject({ turn: 1 });
    expect(read("turn=-1")).toMatchObject({ turn: 1 });
    expect(read("turn=03")).toMatchObject({ turn: 3 });
    // An item of another turn is not selectable on this one.
    expect(read("turn=1&item=obs:call_2")).toMatchObject({ item: null });
    // An excluded row can be selected.
    expect(read("turn=3&item=mem:cached-test-results").item).toBe("mem:cached-test-results");
  });

  it("writes only what differs from the defaults", () => {
    expect(urlSearch({ turn: 1, tab: "trace", selectedItemId: null }, injection)).toBe("");
    expect(urlSearch({ turn: 3, tab: "diff", selectedItemId: "obs:call_2" }, injection)).toBe(
      "?turn=3&tab=diff&item=obs%3Acall_2",
    );
  });

  it("round-trips", () => {
    const state = { turn: 3, tab: "prompt", selectedItemId: "obs:call_2" } as const;
    const search = new URLSearchParams(urlSearch(state, injection));
    expect(parseUrlState(search, injection)).toEqual({
      turn: 3,
      tab: "prompt",
      item: "obs:call_2",
    });
  });

  it("adds a history entry for a turn the user chose and replaces otherwise", () => {
    const { state, apply } = start(injection);
    expect(apply(state, { type: "turn/select", turn: 2 }).history).toBe("push");
    expect(apply(state, { type: "turn/step", delta: 1 }).history).toBe("push");
    expect(apply(state, { type: "play/toggle" }, { type: "tick" }).history).toBe("replace");
    const moved = apply(state, { type: "turn/step", delta: 1 });
    expect(apply(moved, { type: "tab/set", tab: "diff" }).history).toBe("replace");
    expect(apply(moved, { type: "item/select", id: "policy:system" }).history).toBe("replace");
    expect(apply(moved, { type: "url/sync", turn: 1, tab: "trace", item: null }).history).toBe(
      "replace",
    );
  });

  it("lists every candidate and every excluded row as selectable", () => {
    const turn = overflow.turns[1];
    if (!turn) throw new Error("fixture changed");
    const ids = selectableIds(turn);
    expect(ids.has("obs:call_3")).toBe(true);
    expect(ids.has("obs:call_1")).toBe(true);
  });
});
