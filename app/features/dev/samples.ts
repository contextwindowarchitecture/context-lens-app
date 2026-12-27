// Sample props for the component gallery. Every sample starts from a fixture run file. Where the
// fixtures do not contain a state (a hash mismatch, a check in progress, all eleven slots), the
// sample changes a copy of fixture data and says so in its name. Development only: no production
// route imports this module.
import type { LanguageChipProps } from "../../components/LanguageChip";
import type { VerifyStatus } from "../../components/VerifyStrip";
import { receiptPath } from "../../lib/paths";
import { slotIds } from "../../lib/runfile/contract";
import type { RunFile, SlotId, Snapshot, Trace, Turn } from "../../lib/runfile/types";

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

/** "PY", "PY and TS", "PY, RS and GO". */
function listOf(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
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

/** The six states of the verify strip, for an assembled turn and a refused turn of the fixtures. */
export function verifySamples(run: RunFile, assembled: Turn, refusedRun: RunFile, refused: Turn) {
  const results = assembled.cwa.assemblerResults;
  const chip = (state: Chip["state"], id: string, short: string): Chip => ({
    id,
    short,
    state,
    hash: results[id]?.hash ?? null,
  });
  const all = (state: Chip["state"]) =>
    run.assemblers.map(({ id, short }) => chip(state, id, short));
  const total = run.assemblers.length;
  // The assembler that also runs in the browser.
  const local = run.assemblers.find(({ id }) => id === "typescript") ?? run.assemblers[0];
  const others = run.assemblers.filter((assembler) => assembler !== local);
  const last = run.assemblers[run.assemblers.length - 1] ?? local;
  const payloadHash = assembled.cwa.payload?.sha256 ?? null;
  const receiptHref = receiptPath(run.scenario.id, assembled.index);
  const base = { verifyDisabled: false, payloadHash, hashState: "idle", receiptHref } as const;

  const localAt = run.assemblers.indexOf(local);
  const samples: VerifySample[] = [
    {
      ...base,
      name: "Idle",
      chips: all("idle"),
      status: {
        tone: "muted",
        text: `Recorded by ${total} assemblers. Not recomputed in this session yet.`,
      },
    },
    {
      ...base,
      name: "Running (sample: no check is running)",
      chips: run.assemblers.map(({ id, short }, index) =>
        chip(index < localAt ? "match" : index === localAt ? "checking" : "idle", id, short),
      ),
      status: { tone: "muted", text: `Re-assembling the snapshot with ${local.short}…` },
      verifyDisabled: true,
      hashState: "verifying",
    },
    {
      ...base,
      name: "Verified (sample: nothing was recomputed)",
      chips: run.assemblers.map(({ id, short }) => ({
        ...chip("match", id, short),
        source: id === local.id ? "recomputed" : "recorded",
      })),
      status: {
        tone: "ok",
        text: `Recomputed here: the payload hashes to the recorded value, and ${local.short} re-assembled the snapshot to the same bytes. ${listOf(others.map(({ short }) => short))} recorded the same hash.`,
      },
      hashState: "verified",
    },
    {
      ...base,
      name: "Verified, comparison only (sample: nothing was recomputed)",
      chips: all("match"),
      status: {
        tone: "ok",
        text: `The payload hashes to the recorded value. All ${total} assemblers recorded the same hash. Not re-assembled in this browser.`,
      },
      hashState: "verified",
    },
    {
      ...base,
      name: `Mismatch (sample: the hash shown for ${last.short} is the recorded one reversed)`,
      chips: run.assemblers.map(({ id, short }) =>
        id === last.id
          ? { ...chip("mismatch", id, short), hash: reversed(results[id]?.hash ?? "") }
          : chip("match", id, short),
      ),
      status: { tone: "bad", text: `Mismatch: ${last.short} recorded a different hash.` },
      diffHref: "#tabs",
    },
    {
      name: "Refused turn",
      chips: refusedRun.assemblers.map(({ id, short }) => ({
        id,
        short,
        state: "refused",
        hash: null,
        refusedReason: refused.cwa.assemblerResults[id]?.refusedReason ?? null,
      })),
      status: {
        tone: "muted",
        text: `Refused with ${refused.cwa.trace.refused.reason} by all ${refusedRun.assemblers.length} assemblers. There is no payload to hash.`,
      },
      verifyDisabled: true,
      payloadHash: null,
      hashState: "idle",
      receiptHref: receiptPath(refusedRun.scenario.id, refused.index),
    },
  ];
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
