// Run files made for one test from a fixture. Each changed turn is re-assembled here with the
// reference assembler, so the file a test serves is consistent: its trace, payload and recorded
// hashes belong to its snapshot.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { assemble } from "@contextwindowarchitecture/assembler";
import type { Page } from "@playwright/test";

// biome-ignore lint/suspicious/noExplicitAny: a run file edited as plain JSON
type Json = any;

export const fixture = (id: string): Json =>
  JSON.parse(readFileSync(`fixtures/${id}.run.json`, "utf8"));

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Re-assembles one turn after `edit` changed its snapshot, and records the result for every assembler. */
export function reassemble(run: Json, turnIndex: number, edit: (snapshot: Json) => void): void {
  const turn = run.turns.find((candidate: Json) => candidate.index === turnIndex);
  edit(turn.cwa.snapshot);
  const { payload, trace } = assemble(structuredClone(turn.cwa.snapshot), {
    traceId: turn.cwa.trace.trace_id,
  });
  if (payload === null) throw new Error("the edited snapshot was refused");
  const hash = sha256(payload);
  turn.cwa.trace = JSON.parse(JSON.stringify(trace));
  turn.cwa.payload = {
    encoding: "utf-8",
    bytes: payload.byteLength,
    sha256: hash,
    text: new TextDecoder().decode(payload),
  };
  for (const { id } of run.assemblers) {
    turn.cwa.assemblerResults[id] = {
      outcome: "assembled",
      hash,
      inputTokens: turn.cwa.trace.result.input_tokens,
      refusedReason: null,
      snapshotDigest: turn.cwa.trace.context.snapshot_digest,
      traceEqualsReference: true,
    };
  }
}

/** Removes one assembler and what each turn recorded for it. */
export function withoutAssembler(run: Json, id: string): void {
  run.assemblers = run.assemblers.filter((assembler: Json) => assembler.id !== id);
  for (const turn of run.turns) delete turn.cwa.assemblerResults[id];
}

/** Serves `run` as the run file of `scenarioId`. */
export async function serveRun(page: Page, scenarioId: string, run: Json): Promise<void> {
  await page.route(`**/runs/${scenarioId}.run.json`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(run) }),
  );
}
