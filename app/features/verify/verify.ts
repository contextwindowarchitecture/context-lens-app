// The verification sequence for one turn. Pure apart from the functions it is given: hashing,
// the assembler and the clock are passed in, so the sequence can be tested without a browser.
import type { RunFile, Turn } from "../../lib/runfile/types";
import { ASSEMBLER_PACKAGE } from "./assembler-version";
import type { AssembleResult } from "./protocol";

/** The check that is running. */
export type Check =
  | { readonly kind: "payload" }
  | { readonly kind: "reassemble" }
  | { readonly kind: "recorded"; readonly assemblerId: string };

export type CheckState = "pending" | "match" | "mismatch";

/** A check that failed. The first one is what the status line reports. */
export type Failure =
  /**
   * The stored payload does not hash to the value the trace records. `unreadable`: the file
   * `payload.href` names could not be read, so nothing was hashed.
   */
  | { readonly kind: "payload"; readonly unreadable?: true }
  /** The assembler in this browser did not reproduce the stored assembly. */
  | {
      readonly kind: "reassembly";
      readonly what: "rejected" | "refused" | "bytes" | "hash" | "digest";
      /** The refusal reason, when `what` is "refused". */
      readonly reason?: string | null;
    }
  /** An assembler's recorded hash differs from the recomputed one. */
  | { readonly kind: "recorded"; readonly assemblerId: string }
  /** The turn replays an earlier one, and its digest or hash differs from that turn's. */
  | { readonly kind: "replay"; readonly turn: number };

export interface VerifyState {
  readonly phase: "idle" | "running" | "verified" | "mismatch";
  readonly current: Check | null;
  /** Step 1: the payload hashed in this browser, compared with the trace's hash. */
  readonly payload: CheckState;
  /** Step 2. `unavailable`: the assembler could not run here, so nothing was re-assembled. */
  readonly reassembly: CheckState | "unavailable";
  /** Each assembler's hash, by id. For the assembler that ran here, the hash it produced here. */
  readonly assemblers: Readonly<Record<string, CheckState>>;
  /** The SHA-256 this browser computed over the stored payload. */
  readonly computedHash: string | null;
  /** The hash of the payload the assembler produced in this browser. */
  readonly reassembledHash: string | null;
  /** Set on a turn with `replaysTurn`, once compared: whether digest and hash equal that turn's. */
  readonly replay: { readonly turn: number; readonly same: boolean } | null;
  readonly failures: readonly Failure[];
}

export const IDLE: VerifyState = Object.freeze({
  phase: "idle",
  current: null,
  payload: "pending",
  reassembly: "pending",
  assemblers: Object.freeze({}),
  computedHash: null,
  reassembledHash: null,
  replay: null,
  failures: Object.freeze([]),
});

export interface VerifyDependencies {
  /** The stored payload's bytes: `payload.text` as UTF-8, or the file `payload.href` names. */
  payloadBytes(turn: Turn): Promise<Uint8Array>;
  /** SHA-256 as lowercase hex. */
  hash(bytes: Uint8Array): Promise<string>;
  /** Runs the assembler on a snapshot. A rejection means it could not run in this browser. */
  assemble(snapshot: unknown, traceId: string): Promise<AssembleResult>;
  /** Resolves after `ms`; keeps each step on screen long enough to read. */
  sleep(ms: number): Promise<void>;
  /** The shortest time one step stays current, in milliseconds. */
  minStepMs: number;
}

/** The entry of `assemblers` that names the assembler bundled into this app, if the run lists it. */
export function localAssembler(run: RunFile) {
  return run.assemblers.find((assembler) => assembler.package === ASSEMBLER_PACKAGE);
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, index) => byte === b[index]);

/**
 * Verifies one assembled turn and reports each step through `onState`. Resolves with the final
 * state, or with null when `signal` aborted; an aborted run reports nothing after the abort.
 *
 * Order: hash the stored payload; re-assemble the snapshot; compare each recorded hash in the
 * order of `assemblers`. Every check runs even after one fails.
 */
export async function verifyTurn(
  run: RunFile,
  turn: Turn,
  dependencies: VerifyDependencies,
  onState: (state: VerifyState) => void,
  signal?: AbortSignal,
): Promise<VerifyState | null> {
  const { cwa } = turn;
  const { payload, trace } = cwa;
  if (payload === null || trace.result === null) {
    throw new Error("verifyTurn: a refused turn has no payload to verify");
  }
  const recordedHash = trace.result.hash;
  const local = localAssembler(run);

  let state: VerifyState = { ...IDLE, phase: "running" };
  const failures: Failure[] = [];
  const update = (changes: Partial<VerifyState>) => {
    state = { ...state, ...changes, failures: [...failures] };
    if (!signal?.aborted) onState(state);
  };
  /** Runs one step for at least the minimum time. Resolves false when the run was aborted. */
  const step = async <T>(current: Check, work: () => Promise<T>): Promise<[boolean, T]> => {
    update({ current });
    const [result] = await Promise.all([work(), dependencies.sleep(dependencies.minStepMs)]);
    return [!signal?.aborted, result];
  };

  // Step 1: the stored payload hashes to the value the trace records.
  const [afterHash, hashed] = await step({ kind: "payload" }, async () => {
    // A payload stored by link may fail to load. That is a failed check, not a failed run.
    const bytes = await dependencies.payloadBytes(turn).catch(() => null);
    return bytes === null ? null : { bytes, hash: await dependencies.hash(bytes) };
  });
  if (!afterHash) return null;
  const payloadOk = hashed?.hash === recordedHash && hashed.hash === payload.sha256;
  if (hashed === null) failures.push({ kind: "payload", unreadable: true });
  else if (!payloadOk) failures.push({ kind: "payload" });
  update({ payload: payloadOk ? "match" : "mismatch", computedHash: hashed?.hash ?? null });

  // Step 2: the assembler in this browser produces the same bytes, hash and snapshot digest.
  const [afterAssembly, assembly] = await step({ kind: "reassemble" }, () =>
    dependencies.assemble(cwa.snapshot, trace.trace_id).catch(() => null),
  );
  if (!afterAssembly) return null;

  let reassembly: VerifyState["reassembly"] = "unavailable";
  let reassembledHash: string | null = null;
  let digest = trace.context.snapshot_digest;
  const assemblers: Record<string, CheckState> = {};

  if (assembly?.kind === "rejected") {
    reassembly = "mismatch";
    failures.push({ kind: "reassembly", what: "rejected" });
  } else if (assembly?.kind === "assembly") {
    const produced = assembly.trace;
    reassembledHash = produced.result?.hash ?? null;
    digest = produced.context.snapshot_digest;
    const what =
      assembly.payload === null
        ? "refused"
        : hashed !== null && !sameBytes(assembly.payload, hashed.bytes)
          ? "bytes"
          : reassembledHash !== recordedHash
            ? "hash"
            : digest !== trace.context.snapshot_digest
              ? "digest"
              : null;
    reassembly = what === null ? "match" : "mismatch";
    if (what === "refused") {
      failures.push({ kind: "reassembly", what, reason: produced.refused.reason });
    } else if (what !== null) {
      failures.push({ kind: "reassembly", what });
    }
  }
  // An unsupported tokenizer or renderer, or anything else thrown, leaves `unavailable`:
  // the snapshot was not re-assembled here, which is not evidence of a mismatch.

  // The hash every recorded hash must equal: the one re-assembled here, else the one hashed here,
  // else the trace's own when neither could be computed (the run is a mismatch already).
  const reference = reassembledHash ?? hashed?.hash ?? recordedHash;
  const recordedMatches = (id: string) => {
    const result = cwa.assemblerResults[id];
    return result?.outcome === "assembled" && result.hash !== null && result.hash === reference;
  };
  const settle = (id: string) => {
    const ok = recordedMatches(id);
    assemblers[id] = ok ? "match" : "mismatch";
    if (!ok) failures.push({ kind: "recorded", assemblerId: id });
  };

  // The local assembler's chip settles with step 2 when it ran here.
  if (local && reassembly !== "unavailable") {
    if (reassembly === "match") settle(local.id);
    else assemblers[local.id] = "mismatch";
  }
  update({ reassembly, reassembledHash, assemblers: { ...assemblers } });

  // Step 3: every other recorded hash, in declared order.
  for (const { id } of run.assemblers) {
    if (id in assemblers) continue;
    const [afterCompare] = await step({ kind: "recorded", assemblerId: id }, async () => {});
    if (!afterCompare) return null;
    settle(id);
    update({ assemblers: { ...assemblers } });
  }

  // A turn that replays an earlier one must have that turn's digest and hash.
  let replay: VerifyState["replay"] = null;
  if (turn.replaysTurn !== undefined) {
    const earlier = run.turns.find((other) => other.index === turn.replaysTurn);
    const same =
      earlier !== undefined &&
      earlier.cwa.trace.context.snapshot_digest === digest &&
      earlier.cwa.trace.result?.hash === reference;
    replay = { turn: turn.replaysTurn, same };
    if (!same) failures.push({ kind: "replay", turn: turn.replaysTurn });
  }

  update({ phase: failures.length === 0 ? "verified" : "mismatch", current: null, replay });
  return signal?.aborted ? null : state;
}
