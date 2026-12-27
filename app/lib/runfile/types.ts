// The run file as the loader returns it: the generated wrapper types with the CWA objects typed.
import type {
  Annotation,
  AssemblerDef,
  AssemblerResult,
  ContextLensRunFile,
  Fault,
  ModelOutput,
  Payload,
  Pi,
  PiBlock,
  PiReplay,
  Provenance,
  Scenario,
  Cwa as WrapperCwa,
  Turn as WrapperTurn,
} from "./generated/run-file";
import type { CWAAssemblySnapshot } from "./generated/snapshot";
import type { CWAAssemblyTrace } from "./generated/trace";

export type {
  Annotation,
  AssemblerDef,
  AssemblerResult,
  Fault,
  ModelOutput,
  Payload,
  Pi,
  PiBlock,
  PiReplay,
  Provenance,
  Scenario,
};

/** A CWA snapshot, verbatim. Field names are CWA's. */
export type Snapshot = CWAAssemblySnapshot;
/** A CWA trace, verbatim. Field names are CWA's. */
export type Trace = CWAAssemblyTrace;

export type SlotId = Trace["included"][number]["slot"];
export type IncludedRow = Trace["included"][number];
export type CompressedRow = Trace["compressed"][number];
export type ExcludedRow = Trace["excluded"][number];
export type Producer = Snapshot["batches"][number]["producer"];
/** The policy fields an assembler fills when a producer omits them. */
export type PolicyField = Trace["defaults_filled"][number]["field"];

/**
 * A candidate exactly as its producer emitted it. CWA checks items at admission, after the snapshot
 * is frozen, so the snapshot schema guarantees none of an item's fields.
 */
export type CandidateItem = Snapshot["batches"][number]["items"][number];

export type CwaSide = Omit<WrapperCwa, "snapshot" | "trace"> & {
  readonly snapshot: Snapshot;
  readonly trace: Trace;
};
export type Turn = Omit<WrapperTurn, "cwa"> & { readonly cwa: CwaSide };
export type RunFile = Omit<ContextLensRunFile, "turns"> & { readonly turns: readonly Turn[] };
