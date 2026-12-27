// The verification worker: runs the TypeScript CWA assembler on one snapshot per message.
//
// The assembler compiles its schema validators when it loads. The document's Content-Security-Policy
// forbids that, so this script is served with a policy of its own. A worker has no access to the page.
import "./shims/buffer";
import {
  assemble,
  SnapshotRejectedError,
  UnsupportedComponentError,
} from "@contextwindowarchitecture/assembler";
import type { Trace } from "../../lib/runfile/types";
import type { AssembleRequest, AssembleResponse, AssembleResult } from "./protocol";

function run({ snapshot, traceId }: AssembleRequest): AssembleResult {
  try {
    const { payload, trace } = assemble(snapshot, { traceId });
    return { kind: "assembly", payload, trace: trace as unknown as Trace };
  } catch (error) {
    if (error instanceof SnapshotRejectedError) {
      return { kind: "rejected", problems: error.problems };
    }
    if (error instanceof UnsupportedComponentError) {
      return { kind: "unsupported", component: error.component, id: error.id };
    }
    return { kind: "error", message: error instanceof Error ? error.message : String(error) };
  }
}

self.addEventListener("message", (event: MessageEvent<AssembleRequest>) => {
  const response: AssembleResponse = { id: event.data.id, result: run(event.data) };
  self.postMessage(response);
});
