// Sample props for the component gallery. Every sample starts from a fixture run file. Where the
// fixtures do not contain a state (a hash mismatch, a check in progress, all eleven slots), the
// sample changes a copy of fixture data and says so in its name. Development only: no production
// route imports this module.
import type { LanguageChipProps } from "../../components/LanguageChip";
import type { VerifyStatus } from "../../components/VerifyStrip";
import { receiptPath } from "../../lib/paths";
import { slotIds } from "../../lib/runfile/contract";
import type { RunFile, SlotId, Snapshot, Trace, Turn } from "../../lib/runfile/types";
import { chips, hashPillState, statusLine } from "../verify/status";
import { IDLE, type VerifyState } from "../verify/verify";

export const FIXTURE_IDS = ["prompt-injection", "overflow", "crash-resume"] as const;
export type FixtureId = (typeof FIXTURE_IDS)[number];
export type Fixtures = Record<FixtureId, RunFile>;

/** The turn with this `index`. Throws when the fixture no longer has it. */
export function turnOf(run: RunFile, index: number): Turn {
  const turn = run.turns.find((candidate) => candidate.index === index);
  if (!turn) throw new Error(`${run.scenario.id} has no turn ${index}`);
  return turn;
}

/**
 * A snapshot and trace whose profile places all eleven slots, each with one included row.
 * Changed from a fixture turn: the placement and the included rows are replaced. Only the context
 * bar and its legend read it.
 */
export function elevenSlots(turn: Turn): { snapshot: Snapshot; trace: Trace } {
  const { snapshot, trace } = turn.cwa;
  const template = snapshot.profile.placement[0];
  if (!template || trace.result === null) throw new Error("the sample needs an assembled turn");
  const included = (slotIds as readonly SlotId[]).map((slot, index) => ({
    slot,
    item_id: `sample:${slot}`,
    tokens: 240 + 70 * index,
    source_version: "1",
    eligibility: "route-policy",
  }));
  const itemTokens = included.reduce((sum, row) => sum + row.tokens, 0);
  return {
    snapshot: {
      ...snapshot,
      profile: {
        ...snapshot.profile,
        placement: included.map(({ slot }) => ({
          ...template,
          slot,
        })) as unknown as Snapshot["profile"]["placement"],
      },
    },
    trace: {
      ...trace,
      included,
      result: { ...trace.result, input_tokens: itemTokens + 260 },
    } as Trace,
  };
}

type Chip = LanguageChipProps & { id: string };

export interface VerifySample {
  name: string;
  chips: Chip[];
  status: VerifyStatus;
  verifyDisabled: boolean;
  payloadHash: string | null;
  hashState: "idle" | "verifying" | "verified";
  receiptHref: string;
  diffHref?: string;
}

/**
 * The six states of the verify strip, for an assembled turn and a refused turn of the fixtures.
 * Each sample is a verification state written by hand; the sentences and chips come from the
 * same functions the run view uses.
 */
export function verifySamples(run: RunFile, assembled: Turn, refusedRun: RunFile, refused: Turn) {
  const hash = assembled.cwa.trace.result?.hash ?? null;
  const results = assembled.cwa.assemblerResults;
  const last = run.assemblers[run.assemblers.length - 1];
  const allMatch = Object.fromEntries(run.assemblers.map(({ id }) => [id, "match" as const]));
  const checked = { payload: "match", computedHash: hash } as const;

  // A copy of the turn in which the last assembler recorded another hash.
  const lastResult = last ? results[last.id] : undefined;
  const differing: Turn =
    last && lastResult
      ? {
          ...assembled,
          cwa: {
            ...assembled.cwa,
            assemblerResults: {
              ...results,
              [last.id]: { ...lastResult, hash: reversed(lastResult.hash ?? "") },
            },
          },
        }
      : assembled;

  const states: { name: string; turn: Turn; state: VerifyState }[] = [
    { name: "Idle", turn: assembled, state: IDLE },
    {
      name: "Running (sample: no check is running)",
      turn: assembled,
      state: { ...IDLE, ...checked, phase: "running", current: { kind: "reassemble" } },
    },
    {
      name: "Verified (sample: nothing was recomputed)",
      turn: assembled,
      state: {
        ...IDLE,
        ...checked,
        phase: "verified",
        reassembly: "match",
        reassembledHash: hash,
        assemblers: allMatch,
      },
    },
    {
      name: "Verified, comparison only (sample: nothing was recomputed)",
      turn: assembled,
      state: {
        ...IDLE,
        ...checked,
        phase: "verified",
        reassembly: "unavailable",
        assemblers: allMatch,
      },
    },
    {
      name: `Mismatch (sample: the hash shown for ${last?.short} is the recorded one reversed)`,
      turn: differing,
      state: {
        ...IDLE,
        ...checked,
        phase: "mismatch",
        reassembly: "match",
        reassembledHash: hash,
        assemblers: last ? { ...allMatch, [last.id]: "mismatch" } : allMatch,
        failures: last ? [{ kind: "recorded", assemblerId: last.id }] : [],
      },
    },
  ];

  const samples: VerifySample[] = states.map(({ name, turn, state }) => ({
    name,
    chips: chips(run, turn, state),
    status: statusLine(run, turn, state),
    verifyDisabled: state.phase === "running",
    payloadHash: turn.cwa.payload?.sha256 ?? null,
    hashState: hashPillState(state),
    receiptHref: receiptPath(run.scenario.id, turn.index),
    ...(state.phase === "mismatch" ? { diffHref: "#tabs" } : {}),
  }));
  samples.push({
    name: "Refused turn",
    chips: chips(refusedRun, refused, IDLE),
    status: statusLine(refusedRun, refused, IDLE),
    verifyDisabled: true,
    payloadHash: null,
    hashState: "idle",
    receiptHref: receiptPath(refusedRun.scenario.id, refused.index),
  });
  return samples;
}

/** A hash that differs from the recorded one, for the mismatch samples. */
export function reversed(hash: string): string {
  return [...hash].reverse().join("");
}

/** Refusal codes with their recovery action, one per guidance sentence and one without guidance. */
export const refusalVariants: ReadonlyArray<{ reason: string; recoveryAction?: string }> = [
  { reason: "evidence_required", recoveryAction: "request_context" },
  { reason: "evidence_required", recoveryAction: "precompute_summary" },
  { reason: "evidence_required", recoveryAction: "retrieve_narrower" },
  { reason: "required_slot_missing" },
  { reason: "conflict_unresolved" },
  { reason: "slot_floor_over_budget" },
];

/** Ten turns, to show the timeline scrolling. Changed from a fixture: its turns are repeated. */
export function tenTurns(run: RunFile) {
  return Array.from({ length: 10 }, (_, at) => run.turns[at % run.turns.length])
    .filter((turn) => turn !== undefined)
    .map(({ title, marker }, at) => ({ index: at + 1, title, marker }));
}
