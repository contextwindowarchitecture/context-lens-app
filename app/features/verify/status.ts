// What the verify strip shows for a turn and a verification state: the status sentence,
// one chip per assembler, and the state of the payload hash pill. Pure.
import { count } from "../../lib/runfile/format";
import type { AssemblerDef, RunFile, Turn } from "../../lib/runfile/types";
import { ASSEMBLER_VERSION } from "./assembler-version";
import { type Failure, localAssembler, type VerifyState } from "./verify";

export interface StatusLine {
  text: string;
  tone: "muted" | "ok" | "bad";
}

export interface Chip {
  id: string;
  short: string;
  hash: string | null;
  state: "idle" | "checking" | "match" | "mismatch" | "refused";
  refusedReason?: string | null;
  /** Only a hash this browser computed is `recomputed`. */
  source: "recomputed" | "recorded";
}

/** "PY", "PY and RS", "PY, RS and GO". */
export function listOf(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** How the assembler that runs in this browser is named in a sentence. */
function localName(local: AssemblerDef | undefined): string {
  return local?.short ?? "the TypeScript assembler";
}

/** The sentence added on a turn that replays an earlier one. Also shown on the Diff tab. */
export const replaySentence = (turn: number) => `Same digest and hash as turn ${turn}.`;

function failureText(failure: Failure, run: RunFile): string {
  const local = localName(localAssembler(run));
  switch (failure.kind) {
    case "payload":
      return failure.unreadable
        ? "Mismatch: the stored payload could not be read, so it was not hashed."
        : "Mismatch: the payload does not hash to the recorded value.";
    case "reassembly":
      switch (failure.what) {
        case "rejected":
          return `Mismatch: ${local} rejected the snapshot.`;
        case "refused":
          return `Mismatch: ${local} refused the snapshot with ${failure.reason ?? "no reason"}.`;
        case "digest":
          return `Mismatch: ${local} computed a different snapshot digest.`;
        default:
          return `Mismatch: ${local} re-assembled the snapshot to different bytes.`;
      }
    case "recorded": {
      const short = run.assemblers.find(({ id }) => id === failure.assemblerId)?.short;
      return `Mismatch: ${short ?? failure.assemblerId} recorded a different hash.`;
    }
    case "replay":
      return `Mismatch: the digest or hash differs from turn ${failure.turn}'s.`;
  }
}

/** The status sentence. It names what this browser recomputed and what was only recorded. */
export function statusLine(run: RunFile, turn: Turn, state: VerifyState): StatusLine {
  const total = run.assemblers.length;
  const { trace, assemblerResults } = turn.cwa;

  if (trace.refused.bool) {
    const reason = trace.refused.reason;
    const agreeing = run.assemblers.filter(({ id }) => {
      const result = assemblerResults[id];
      return result?.outcome === "refused" && result.refusedReason === reason;
    }).length;
    const who =
      agreeing === total
        ? `Refused with ${reason} by all ${count(total, "assembler")}.`
        : `Refused with ${reason}. ${agreeing} of ${count(total, "assembler")} recorded that reason.`;
    return { tone: "muted", text: `${who} There is no payload to hash.` };
  }

  const local = localAssembler(run);
  switch (state.phase) {
    case "idle":
      return {
        tone: "muted",
        text: `Recorded by ${count(total, "assembler")}. Not recomputed in this session yet.`,
      };
    case "running": {
      const { current } = state;
      if (current?.kind === "reassemble") {
        return { tone: "muted", text: `Re-assembling the snapshot with ${localName(local)}…` };
      }
      if (current?.kind === "recorded") {
        const short = run.assemblers.find(({ id }) => id === current.assemblerId)?.short;
        return { tone: "muted", text: `Comparing ${short ?? current.assemblerId}…` };
      }
      return { tone: "muted", text: "Hashing the payload…" };
    }
    case "mismatch": {
      const [first] = state.failures;
      const text = first ? failureText(first, run) : "Mismatch.";
      return {
        tone: "bad",
        text:
          state.reassembly === "unavailable" ? `${text} Not re-assembled in this browser.` : text,
      };
    }
    case "verified": {
      const sentences: string[] = [];
      if (state.reassembly === "unavailable") {
        sentences.push(
          "The payload hashes to the recorded value.",
          total === 1
            ? "1 assembler recorded that hash."
            : `All ${total} assemblers recorded the same hash.`,
          "Not re-assembled in this browser.",
        );
      } else {
        sentences.push(
          `Recomputed here: the payload hashes to the recorded value, and ${localName(local)} re-assembled the snapshot to the same bytes.`,
        );
        const others = run.assemblers.filter((assembler) => assembler !== local);
        if (others.length > 0) {
          sentences.push(`${listOf(others.map(({ short }) => short))} recorded the same hash.`);
        }
        // The claim is about the snapshot, so another version may verify; the line names the one that ran.
        if (local === undefined || local.version !== ASSEMBLER_VERSION) {
          const recorded = local ? `the run recorded ${local.version}` : "the run lists none";
          sentences.push(`This browser ran version ${ASSEMBLER_VERSION}; ${recorded}.`);
        }
      }
      if (state.replay?.same) sentences.push(replaySentence(state.replay.turn));
      return { tone: "ok", text: sentences.join(" ") };
    }
  }
}

/** One chip per entry in `assemblers`, in order. */
export function chips(run: RunFile, turn: Turn, state: VerifyState): Chip[] {
  const local = localAssembler(run);
  return run.assemblers.map(({ id, short }) => {
    const result = turn.cwa.assemblerResults[id];
    if (turn.cwa.trace.refused.bool) {
      return {
        id,
        short,
        hash: null,
        state: "refused",
        refusedReason: result?.refusedReason ?? null,
        source: "recorded",
      };
    }
    const ranHere = id === local?.id && state.reassembledHash !== null;
    const checking =
      (state.current?.kind === "recorded" && state.current.assemblerId === id) ||
      (state.current?.kind === "reassemble" && id === local?.id);
    const settled = state.assemblers[id];
    return {
      id,
      short,
      hash: ranHere ? state.reassembledHash : (result?.hash ?? null),
      state: checking
        ? "checking"
        : settled === undefined || settled === "pending"
          ? "idle"
          : settled,
      source: ranHere ? "recomputed" : "recorded",
    };
  });
}

/** The payload hash pill: spinning while a verification runs, checked once it ended verified. */
export function hashPillState(state: VerifyState): "idle" | "verifying" | "verified" {
  if (state.phase === "running") return "verifying";
  return state.phase === "verified" ? "verified" : "idle";
}

/** What the CWA pane of the Diff tab says about re-assembly. */
export function reassemblyNote(state: VerifyState): StatusLine {
  if (state.phase === "running") return { tone: "muted", text: "Re-assembling the snapshot…" };
  if (state.reassembly === "match" && state.phase === "verified") {
    return { tone: "ok", text: "Re-assembled from the snapshot: identical bytes" };
  }
  if (state.reassembly === "mismatch") {
    return { tone: "bad", text: "Re-assembled from the snapshot: the result differs" };
  }
  if (state.reassembly === "unavailable") {
    return { tone: "muted", text: "The snapshot was not re-assembled in this browser." };
  }
  if (state.phase === "mismatch") {
    return { tone: "bad", text: "Verification found a mismatch." };
  }
  return { tone: "muted", text: "Press Verify replay to re-assemble this snapshot." };
}
