// The page's side of the verification worker.
import type { AssembleRequest, AssembleResponse, AssembleResult } from "./protocol";

/** Why no result came back: the worker did not load, or it failed while running. */
export class WorkerUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkerUnavailableError";
  }
}

export interface Assembler {
  /** Assembles one snapshot. Rejects with WorkerUnavailableError when the worker cannot answer. */
  assemble(snapshot: unknown, traceId: string): Promise<AssembleResult>;
  dispose(): void;
}

/**
 * Starts the worker. The script is fetched here, on the first verification, and not with the page.
 * A failed worker rejects every pending and later request; create a new one to try again.
 */
export function createAssembler(): Assembler {
  const pending = new Map<
    number,
    { resolve: (result: AssembleResult) => void; reject: (error: Error) => void }
  >();
  let failure: WorkerUnavailableError | undefined;
  let nextId = 1;
  let worker: Worker | undefined;

  const fail = (message: string) => {
    failure = new WorkerUnavailableError(message);
    for (const { reject } of pending.values()) reject(failure);
    pending.clear();
    worker?.terminate();
  };

  try {
    worker = new Worker(new URL("./verify-worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (event: MessageEvent<AssembleResponse>) => {
      pending.get(event.data.id)?.resolve(event.data.result);
      pending.delete(event.data.id);
    });
    // Fired when the script fails to load, is blocked, or throws outside a message handler.
    worker.addEventListener("error", (event) => {
      event.preventDefault();
      fail(event.message || "The verification worker failed to start.");
    });
    worker.addEventListener("messageerror", () => fail("The worker's answer could not be read."));
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  return {
    assemble(snapshot, traceId) {
      if (failure) return Promise.reject(failure);
      return new Promise((resolve, reject) => {
        const request: AssembleRequest = { id: nextId++, snapshot, traceId };
        pending.set(request.id, { resolve, reject });
        worker?.postMessage(request);
      });
    },
    dispose() {
      fail("The verification worker was stopped.");
    },
  };
}
