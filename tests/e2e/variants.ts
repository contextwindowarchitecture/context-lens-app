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

const find = (snapshot: Json, producer: string): Json =>
  snapshot.batches.find((batch: Json) => batch.producer.id === producer);

/**
 * Prompt injection with one more assembler removed and, on turn 3, an item in a slot no fixture
 * places: `evidence.knowledge`.
 */
export function extraSlotRun(): Json {
  const run = fixture("prompt-injection");
  withoutAssembler(run, "go");
  reassemble(run, 3, (snapshot) => {
    snapshot.profile.placement.splice(6, 0, { slot: "evidence.knowledge", wrap: "xml:knowledge" });
    snapshot.route_policy.producers["tool-runner"].slots.push("evidence.knowledge");
    find(snapshot, "tool-runner").items.push({
      id: "doc:style-guide",
      slot: "evidence.knowledge",
      source: "search:docs/style.md",
      source_version: `sha256:${"ab".repeat(32)}`,
      authority: "reference_only",
      trust: "unverified",
      relevance: 0.9,
      freshness: "2026-11-18T16:12:55Z",
      body: "Use four spaces. Keep lines under 100 characters.\n",
      lineage: "verbatim",
      injection_risk: "untrusted_content",
    });
  });
  return run;
}

/**
 * Prompt injection with, on turn 3, `history` more history items and one tool result of
 * `lines` lines, on both sides. The budget is raised so that every item is included.
 */
export function largeRun(history: number, lines: number): Json {
  const run = fixture("prompt-injection");
  const turn = run.turns[2];
  const log = Array.from({ length: lines }, (_, line) => `line ${line + 1}: PASSED test_${line}`);
  const messages = Array.from({ length: history }, (_, at) => ({
    role: at % 2 === 0 ? "user" : "assistant",
    text: `Earlier message ${at + 1} of ${history}.`,
  }));

  reassemble(run, 3, (snapshot) => {
    snapshot.budget.input = 400_000;
    find(snapshot, "conversation").items.unshift(
      ...messages.map(({ role, text }, at) => ({
        id: `turn:early-${at + 1}`,
        slot: "interaction.history",
        source: `turn:early-${at + 1}`,
        source_version: "1",
        authority: role === "user" ? "user" : "untrusted",
        trust: "unverified",
        freshness: "2026-11-18T16:00:00Z",
        body: text,
        lineage: role === "user" ? "verbatim" : "generated",
        injection_risk: "untrusted_content",
      })),
    );
    find(snapshot, "tool-runner").items.push({
      id: "obs:long-log",
      slot: "evidence.tool_results",
      source: "bash:pytest -v",
      source_version: `sha256:${"cd".repeat(32)}`,
      authority: "observation",
      trust: "unverified",
      freshness: "2026-11-18T16:12:55Z",
      body: log.join("\n"),
      lineage: "verbatim",
      injection_risk: "untrusted_content",
    });
  });

  // The same content in Pi's request: the messages before the tool results, the log after them.
  const { blocks } = turn.pi;
  const firstResult = blocks.findIndex((block: Json) => block.group === "tool_results");
  blocks.splice(
    firstResult,
    0,
    ...messages.map(({ role, text }) => ({ group: "messages", kind: "block", role, text })),
  );
  blocks.push({
    group: "tool_results",
    kind: "block",
    role: "tool_result · bash:pytest -v",
    text: log.join("\n"),
  });
  for (const annotation of turn.annotations) {
    if (annotation.piBlock >= firstResult) annotation.piBlock += history;
  }
  return run;
}
