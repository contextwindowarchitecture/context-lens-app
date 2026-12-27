// Messages between the page and the verification worker.
import type { Trace } from "../../lib/runfile/types";

export interface AssembleRequest {
  id: number;
  /** A CWA snapshot, verbatim from the run file. */
  snapshot: unknown;
  /** The recorded trace id. Trace ids may differ between runs; passing it keeps the assembler from drawing one. */
  traceId: string;
}

export type AssembleResult =
  /** The assembler ran. `payload` is null when it refused. */
  | { kind: "assembly"; payload: Uint8Array | null; trace: Trace }
  /** The assembler rejected the snapshot: it fails its schemas or a snapshot check. */
  | { kind: "rejected"; problems: readonly string[] }
  /** The snapshot names a tokenizer or renderer this assembler does not provide. */
  | { kind: "unsupported"; component: "tokenizer" | "renderer"; id: string }
  /** Anything else the assembler threw. */
  | { kind: "error"; message: string };

export interface AssembleResponse {
  id: number;
  result: AssembleResult;
}
