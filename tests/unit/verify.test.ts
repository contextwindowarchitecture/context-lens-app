import { createHash } from "node:crypto";
import { assemble } from "@contextwindowarchitecture/assembler";
import { describe, expect, it } from "vitest";
import { ASSEMBLER_VERSION } from "../../app/features/verify/assembler-version";
import type { AssembleResult } from "../../app/features/verify/protocol";
import {
  chips,
  hashPillState,
  listOf,
  reassemblyNote,
  statusLine,
} from "../../app/features/verify/status";
import {
  IDLE,
  type VerifyDependencies,
  type VerifyState,
  verifyTurn,
} from "../../app/features/verify/verify";
import type { RunFile, Trace, Turn } from "../../app/lib/runfile/types";
import { loadFixture, scenarioIds } from "./fixtures";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** The real assembler, in Node, behind the worker's result shape. */
function assembleHere(snapshot: unknown, traceId: string): Promise<AssembleResult> {
  const { payload, trace } = assemble(structuredClone(snapshot), { traceId });
  return Promise.resolve({ kind: "assembly", payload, trace: trace as unknown as Trace });
}

const dependencies = (overrides: Partial<VerifyDependencies> = {}): VerifyDependencies => ({
  payloadBytes: async (turn) => new TextEncoder().encode(turn.cwa.payload?.text ?? ""),
  hash: async (bytes) => sha256(bytes),
  assemble: assembleHere,
  sleep: async () => {},
  minStepMs: 0,
  ...overrides,
});

async function verify(run: RunFile, turn: Turn, overrides: Partial<VerifyDependencies> = {}) {
  const states: VerifyState[] = [];
  const final = await verifyTurn(run, turn, dependencies(overrides), (state) => states.push(state));
  if (final === null) throw new Error("the run was aborted");
  return { final, states };
}

const turnAt = (run: RunFile, index: number) => {
  const turn = run.turns.find((candidate) => candidate.index === index);
  if (!turn) throw new Error(`no turn ${index}`);
  return turn;
};

/** A copy of a turn with its CWA side changed. */
// biome-ignore lint/suspicious/noExplicitAny: the edit breaks the turn on purpose
function edited(turn: Turn, edit: (cwa: any) => void): Turn {
  const copy = structuredClone(turn);
  edit(copy.cwa);
  return copy;
}

describe("verifyTurn on the fixtures", () => {
  it("verifies every assembled turn with the real assembler", async () => {
    let assembled = 0;
    for (const id of scenarioIds) {
      const run = loadFixture(id);
      for (const turn of run.turns) {
        if (turn.cwa.payload === null) continue;
        assembled++;
        const { final } = await verify(run, turn);
        expect(final.phase, `${id} turn ${turn.index}`).toBe("verified");
        expect(final.failures).toEqual([]);
        expect(final.reassembly).toBe("match");
        expect(final.computedHash).toBe(turn.cwa.payload.sha256);
        expect(final.reassembledHash).toBe(turn.cwa.payload.sha256);
        expect(Object.values(final.assemblers)).toEqual(run.assemblers.map(() => "match"));
      }
    }
    expect(assembled).toBe(12);
  });

  it("refuses to run on a refused turn", async () => {
    const run = loadFixture("overflow");
    await expect(verify(run, turnAt(run, 4))).rejects.toThrow("refused turn");
  });

  it("runs the checks in order: payload, re-assembly, then the other assemblers as declared", async () => {
    const run = loadFixture("prompt-injection");
    const { states } = await verify(run, turnAt(run, 3));
    const order = states
      .map(({ current }) =>
        current === null
          ? "done"
          : current.kind === "recorded"
            ? current.assemblerId
            : current.kind,
      )
      .filter((step, index, all) => step !== all[index - 1]);
    expect(order).toEqual(["payload", "reassemble", "python", "rust", "go", "done"]);
    // The local assembler settles with the re-assembly, before any recorded comparison.
    const afterAssembly = states.find((state) => state.reassembly !== "pending");
    expect(afterAssembly?.assemblers).toEqual({ typescript: "match" });
  });

  it("states that a replayed turn has the earlier turn's digest and hash", async () => {
    const run = loadFixture("crash-resume");
    const { final } = await verify(run, turnAt(run, 5));
    expect(final.replay).toEqual({ turn: 4, same: true });
    expect(statusLine(run, turnAt(run, 5), final).text).toMatch(
      /Same digest and hash as turn 4\.$/,
    );
  });
});

describe("verifyTurn on changed data", () => {
  const run = loadFixture("prompt-injection");
  const turn = turnAt(run, 3);

  it("fails step 1 when one byte of the stored payload changes", async () => {
    const changed = edited(turn, (cwa) => {
      cwa.payload.text = cwa.payload.text.replace("a", "b");
    });
    const { final } = await verify(run, changed);
    expect(final.phase).toBe("mismatch");
    expect(final.payload).toBe("mismatch");
    expect(final.failures[0]).toEqual({ kind: "payload" });
    expect(final.failures).toContainEqual({ kind: "reassembly", what: "bytes" });
    expect(statusLine(run, changed, final)).toEqual({
      tone: "bad",
      text: "Mismatch: the payload does not hash to the recorded value.",
    });
    expect(hashPillState(final)).toBe("idle");
  });

  it("fails step 2 when one field of the snapshot changes", async () => {
    const changed = edited(turn, (cwa) => {
      cwa.snapshot.budget.input -= 1;
    });
    const { final } = await verify(run, changed);
    expect(final.phase).toBe("mismatch");
    expect(final.payload).toBe("match");
    expect(final.reassembly).toBe("mismatch");
    expect(final.failures[0]?.kind).toBe("reassembly");
    expect(statusLine(run, changed, final).text).toMatch(/^Mismatch: TS /);
    expect(chips(run, changed, final).find(({ id }) => id === "typescript")?.state).toBe(
      "mismatch",
    );
  });

  it("fails step 2 when the assembler rejects the snapshot", async () => {
    const { final } = await verify(run, turn, {
      assemble: async () => ({ kind: "rejected", problems: ["/budget is invalid"] }),
    });
    expect(final.failures).toEqual([{ kind: "reassembly", what: "rejected" }]);
    expect(statusLine(run, turn, final).text).toBe("Mismatch: TS rejected the snapshot.");
    // The recorded hashes still equal the hash computed over the stored payload.
    expect(final.assemblers).toMatchObject({ python: "match", rust: "match", go: "match" });
  });

  it("fails step 3 for the assembler whose recorded hash differs, and names it", async () => {
    const changed = edited(turn, (cwa) => {
      cwa.assemblerResults.go.hash = cwa.assemblerResults.go.hash.split("").reverse().join("");
    });
    const { final } = await verify(run, changed);
    expect(final.phase).toBe("mismatch");
    expect(final.failures).toEqual([{ kind: "recorded", assemblerId: "go" }]);
    expect(final.assemblers).toEqual({
      typescript: "match",
      python: "match",
      rust: "match",
      go: "mismatch",
    });
    expect(statusLine(run, changed, final).text).toBe("Mismatch: GO recorded a different hash.");
  });

  it("fails when a replayed turn differs from the turn it replays", async () => {
    const crash = loadFixture("crash-resume");
    const other = {
      ...crash,
      turns: crash.turns.map((t) => (t.index === 4 ? turnAt(crash, 3) : t)),
    };
    const resumed = turnAt(crash, 5);
    const { final } = await verify(
      { ...other, turns: other.turns.map((t, i) => ({ ...t, index: i + 1 })) } as RunFile,
      resumed,
    );
    expect(final.replay).toEqual({ turn: 4, same: false });
    expect(final.failures).toEqual([{ kind: "replay", turn: 4 }]);
    expect(statusLine(crash, resumed, final).text).toBe(
      "Mismatch: the digest or hash differs from turn 4's.",
    );
  });
});

describe("verifyTurn without an assembler in this browser", () => {
  const run = loadFixture("prompt-injection");
  const turn = turnAt(run, 3);
  const unavailable = { assemble: () => Promise.reject(new Error("blocked")) };

  it("completes with the payload hash and the recorded comparisons, and says so", async () => {
    const { final, states } = await verify(run, turn, unavailable);
    expect(final.phase).toBe("verified");
    expect(final.reassembly).toBe("unavailable");
    expect(final.reassembledHash).toBeNull();
    // Every assembler, the local one included, is a recorded comparison.
    expect(
      states.flatMap(({ current }) => (current?.kind === "recorded" ? [current.assemblerId] : [])),
    ).toEqual(expect.arrayContaining(["python", "typescript", "rust", "go"]));
    expect(statusLine(run, turn, final)).toEqual({
      tone: "ok",
      text: "The payload hashes to the recorded value. All 4 assemblers recorded the same hash. Not re-assembled in this browser.",
    });
    expect(chips(run, turn, final).every(({ source }) => source === "recorded")).toBe(true);
    expect(reassemblyNote(final).text).toBe("The snapshot was not re-assembled in this browser.");
  });

  it("treats an unsupported tokenizer or a thrown error the same way", async () => {
    for (const result of [
      { kind: "unsupported", component: "tokenizer", id: "other/v1" },
      { kind: "error", message: "boom" },
    ] as const) {
      const { final } = await verify(run, turn, { assemble: async () => result });
      expect(final.phase).toBe("verified");
      expect(final.reassembly).toBe("unavailable");
    }
  });

  it("reports a changed payload against the recorded hashes", async () => {
    const changed = edited(turn, (cwa) => {
      cwa.payload.text += " ";
    });
    const { final } = await verify(run, changed, unavailable);
    expect(final.phase).toBe("mismatch");
    expect(Object.values(final.assemblers)).toEqual([
      "mismatch",
      "mismatch",
      "mismatch",
      "mismatch",
    ]);
    expect(statusLine(run, changed, final).text).toBe(
      "Mismatch: the payload does not hash to the recorded value. Not re-assembled in this browser.",
    );
  });
});

describe("cancelling a verification", () => {
  it("reports nothing after the signal aborts and resolves with null", async () => {
    const run = loadFixture("prompt-injection");
    const controller = new AbortController();
    const states: VerifyState[] = [];
    const final = await verifyTurn(
      run,
      turnAt(run, 3),
      dependencies({
        assemble: (snapshot, traceId) => {
          controller.abort();
          return assembleHere(snapshot, traceId);
        },
      }),
      (state) => states.push(state),
      controller.signal,
    );
    expect(final).toBeNull();
    expect(states.every((state) => state.phase === "running")).toBe(true);
    expect(states.at(-1)?.reassembly).toBe("pending");
  });

  it("waits at least the minimum time on every step", async () => {
    const run = loadFixture("prompt-injection");
    const waits: number[] = [];
    await verify(run, turnAt(run, 3), {
      minStepMs: 380,
      sleep: async (ms) => void waits.push(ms),
    });
    // Payload, re-assembly, and three recorded comparisons.
    expect(waits).toEqual([380, 380, 380, 380, 380]);
  });
});

describe("the verify strip's sentences and chips", () => {
  const run = loadFixture("prompt-injection");
  const turn = turnAt(run, 3);
  const hash = turn.cwa.payload?.sha256 ?? "";

  it("says what is recorded before anything ran", () => {
    expect(statusLine(run, turn, IDLE)).toEqual({
      tone: "muted",
      text: "Recorded by 4 assemblers. Not recomputed in this session yet.",
    });
    const idle = chips(run, turn, IDLE);
    expect(idle.map(({ short, state, source, hash: h }) => [short, state, source, h])).toEqual(
      run.assemblers.map(({ short }) => [short, "idle", "recorded", hash]),
    );
    expect(hashPillState(IDLE)).toBe("idle");
    expect(reassemblyNote(IDLE).text).toBe("Press Verify replay to re-assemble this snapshot.");
  });

  it("names the running step", () => {
    const at = (current: VerifyState["current"]) =>
      statusLine(run, turn, { ...IDLE, phase: "running", current }).text;
    expect(at({ kind: "payload" })).toBe("Hashing the payload…");
    expect(at({ kind: "reassemble" })).toBe("Re-assembling the snapshot with TS…");
    expect(at({ kind: "recorded", assemblerId: "python" })).toBe("Comparing PY…");
    const running: VerifyState = { ...IDLE, phase: "running", current: { kind: "reassemble" } };
    expect(chips(run, turn, running).map(({ state }) => state)).toEqual([
      "idle",
      "checking",
      "idle",
      "idle",
    ]);
    expect(hashPillState(running)).toBe("verifying");
  });

  it("separates what was recomputed from what was recorded once verified", async () => {
    const { final } = await verify(run, turn);
    expect(statusLine(run, turn, final)).toEqual({
      tone: "ok",
      text: "Recomputed here: the payload hashes to the recorded value, and TS re-assembled the snapshot to the same bytes. PY, RS and GO recorded the same hash.",
    });
    expect(
      chips(run, turn, final).map(({ short, state, source }) => [short, state, source]),
    ).toEqual([
      ["PY", "match", "recorded"],
      ["TS", "match", "recomputed"],
      ["RS", "match", "recorded"],
      ["GO", "match", "recorded"],
    ]);
    expect(hashPillState(final)).toBe("verified");
    expect(reassemblyNote(final)).toEqual({
      tone: "ok",
      text: "Re-assembled from the snapshot: identical bytes",
    });
  });

  it("names the version that ran when the run recorded another, or lists no such assembler", async () => {
    const older = {
      ...run,
      assemblers: run.assemblers.map((a) =>
        a.id === "typescript" ? { ...a, version: "0.0.2" } : a,
      ),
    } as unknown as RunFile;
    const { final } = await verify(older, turn);
    expect(statusLine(older, turn, final).text).toContain(
      `This browser ran version ${ASSEMBLER_VERSION}; the run recorded 0.0.2.`,
    );

    const three = {
      ...run,
      assemblers: run.assemblers.filter((a) => a.id !== "typescript"),
    } as unknown as RunFile;
    const result = await verify(three, turn);
    expect(result.final.phase).toBe("verified");
    expect(Object.keys(result.final.assemblers)).toEqual(["python", "rust", "go"]);
    expect(statusLine(three, turn, result.final).text).toBe(
      `Recomputed here: the payload hashes to the recorded value, and the TypeScript assembler re-assembled the snapshot to the same bytes. PY, RS and GO recorded the same hash. This browser ran version ${ASSEMBLER_VERSION}; the run lists none.`,
    );
  });

  it("shows a refusal on every chip and offers nothing to hash", () => {
    const overflow = loadFixture("overflow");
    const refused = turnAt(overflow, 4);
    expect(statusLine(overflow, refused, IDLE)).toEqual({
      tone: "muted",
      text: "Refused with protected_content_over_budget by all 4 assemblers. There is no payload to hash.",
    });
    expect(
      chips(overflow, refused, IDLE).map(({ state, refusedReason, hash: h }) => [
        state,
        refusedReason,
        h,
      ]),
    ).toEqual(overflow.assemblers.map(() => ["refused", "protected_content_over_budget", null]));
    const split = edited(refused, (cwa) => {
      cwa.assemblerResults.go.refusedReason = "other";
    });
    expect(statusLine(overflow, split, IDLE).text).toBe(
      "Refused with protected_content_over_budget. 3 of 4 assemblers recorded that reason. There is no payload to hash.",
    );
  });

  it("joins names in a sentence", () => {
    expect([listOf([]), listOf(["PY"]), listOf(["PY", "RS"]), listOf(["PY", "RS", "GO"])]).toEqual([
      "",
      "PY",
      "PY and RS",
      "PY, RS and GO",
    ]);
  });
});

describe("a payload stored by link that cannot be read", () => {
  it("fails the first check, runs the others, and says nothing was hashed", async () => {
    const run = loadFixture("prompt-injection");
    const turn = turnAt(run, 3);
    const { final } = await verify(run, turn, {
      payloadBytes: () => Promise.reject(new Error("payload.href: the server answered 404")),
    });
    expect(final.phase).toBe("mismatch");
    expect(final.payload).toBe("mismatch");
    expect(final.computedHash).toBeNull();
    expect(final.failures).toEqual([{ kind: "payload", unreadable: true }]);
    // The snapshot was still re-assembled, and its hash equals every recorded one.
    expect(final.reassembly).toBe("match");
    expect(Object.values(final.assemblers)).toEqual(run.assemblers.map(() => "match"));
    expect(statusLine(run, turn, final)).toEqual({
      tone: "bad",
      text: "Mismatch: the stored payload could not be read, so it was not hashed.",
    });
  });
});
