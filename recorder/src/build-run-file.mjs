// Pairs the two captured runs of a scenario, turn by turn, and builds the run file.
// Everything in the file comes from the captures and the assemblers, except the scenario's own
// titles, summary and annotations.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { join } from "node:path";
import { assembleWithAll } from "./assemblers.mjs";
import { blocksFromRequest, replayAgainst } from "./blocks.mjs";
import { providerRequest } from "./cwa/snapshot.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

const canonical = (value) =>
  JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : inner,
  );

/**
 * The turns of the run without the extension. A request the server accepted is a turn. Requests
 * it rejected as too long belong to the next accepted request, or form the last turn when none
 * follows. Requests Pi made to summarize older messages are not turns.
 */
function piTurns(capture) {
  const turns = [];
  let rejected = [];
  for (const call of capture.calls) {
    if (call.kind === "summary") continue;
    if (call.status === 400) {
      rejected.push(call);
      continue;
    }
    turns.push({ call, rejected, answered: call.reply !== null });
    rejected = [];
  }
  if (rejected.length > 0) {
    turns.push({ call: rejected.at(-1), rejected: rejected.slice(0, -1), answered: false });
  }
  turns.forEach((turn, index) => {
    const from = index === 0 ? 0 : turns[index - 1].call.index;
    turn.compactions = capture.events.filter(
      (event) =>
        event.kind === "compaction" && event.afterCall >= from && event.afterCall < turn.call.index,
    );
  });
  return turns;
}

/**
 * The process stops of a run, from what was captured. The driver logs each stop with the request
 * it followed. With the extension, the journal marks that call `interrupted` (its snapshot was
 * stored and no answer came) and the call after the restart names it in `replays`. Both runs must
 * have been stopped at the same turns.
 */
function faultsFrom({ scenario, left, pi, cwa, journal }) {
  const turnOfPiCall = (index) => left.findIndex((turn) => turn.call.index === index) + 1;
  const piStops = (pi.kills ?? []).map((kill) => turnOfPiCall(kill.afterCall));
  const faults = journal.calls
    .filter((entry) => entry.status === "interrupted")
    .map((entry) => {
      const resumed = journal.calls.find((candidate) => candidate.replays === entry.call);
      if (!resumed) throw new Error(`${scenario.id}: call ${entry.call} was never made again.`);
      return {
        kind: "kill",
        afterTurn: entry.call,
        point: "after the snapshot was stored",
        resumeTurn: resumed.call,
      };
    });
  const cwaStops = faults.map((fault) => fault.afterTurn);
  if (
    (cwa.kills ?? []).length !== faults.length ||
    JSON.stringify(piStops) !== JSON.stringify(cwaStops)
  ) {
    throw new Error(
      `${scenario.id}: stopped at turns ${piStops.join(", ") || "none"} without the extension and ${cwaStops.join(", ") || "none"} with it.`,
    );
  }
  return faults;
}

const rejection = (call, window) =>
  `The model's server rejected a request of ${call.inputTokens.toLocaleString("en-US")} tokens: its context window is ${window.toLocaleString("en-US")}.`;

/** Fails when a run file's text holds anything that identifies the machine it was recorded on. */
export function assertNothingPrivate(text, extra = []) {
  const user = userInfo();
  const host = hostname();
  const needles = [user.username, user.homedir, host, host.split(".")[0], ...extra].filter(
    (needle) => typeof needle === "string" && needle.length >= 3,
  );
  for (const [name, value] of Object.entries(process.env)) {
    if (/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(name) && value && value.length >= 8)
      needles.push(value);
  }
  for (const needle of needles) {
    if (text.includes(needle)) {
      throw new Error(
        `The recording contains a private value (${needle.length} characters, starting "${needle.slice(0, 2)}…").`,
      );
    }
  }
}

/**
 * `work` is the scenario's work folder, holding `pi.capture.json`, `cwa.capture.json` and
 * `cwa-snapshots/`. `assemblers` comes from `prepareAssemblers`. `spec` is
 * `{ spec, repository, commit }` for the specification the schemas were copied from.
 */
export function buildRunFile({ scenario, work, assemblers, spec, recordedAt }) {
  const pi = JSON.parse(readFileSync(join(work, "pi.capture.json"), "utf8"));
  const cwa = JSON.parse(readFileSync(join(work, "cwa.capture.json"), "utf8"));
  const journal = JSON.parse(readFileSync(join(work, "cwa-snapshots/journal.json"), "utf8"));
  // Every tool call of a scripted scenario is one the scenario allows; a blocked one is an error
  // in the scenario file.
  for (const capture of [pi, cwa]) {
    const [first] = capture.blocked ?? [];
    if (first) {
      throw new Error(
        `${scenario.id}: the gate blocked a ${first.tool} call of a scripted reply (${JSON.stringify(first.input)}).`,
      );
    }
  }
  const left = piTurns(pi);
  if (left.length !== journal.calls.length || left.length !== scenario.calls.length) {
    throw new Error(
      `${scenario.id}: ${left.length} turns without the extension, ${journal.calls.length} with it, ${scenario.calls.length} in the scenario.`,
    );
  }

  const faults = faultsFrom({ scenario, left, pi, cwa, journal });

  // With the extension every request the server received is one assembled call, in order.
  const sent = cwa.calls.slice();
  const turns = [];
  let summarized;
  journal.calls.forEach((entry, index) => {
    const step = scenario.calls[index];
    const snapshotBytes = readFileSync(join(work, "cwa-snapshots", entry.snapshot));
    const { trace, payload, assemblerResults } = assembleWithAll(assemblers, snapshotBytes);
    const refused = payload === null;

    let request;
    let cwaCall = null;
    if (!refused) {
      if (sha256(payload) !== entry.payloadHash) {
        throw new Error(
          `${scenario.id} turn ${index + 1}: the extension assembled a different payload.`,
        );
      }
      cwaCall = sent.shift();
      const limits = scenario.models[cwaCall.body.model];
      const expected = providerRequest(payload.toString("utf8"), {
        model: cwaCall.body.model,
        maxTokens: limits.maxTokens,
      });
      if (canonical(expected) !== canonical(cwaCall.body)) {
        throw new Error(
          `${scenario.id} turn ${index + 1}: the request Pi sent is not the payload's.`,
        );
      }
      request = cwaCall.body;
    }

    const piTurn = left[index];
    // A summary stays in later requests, so the count of the latest compaction carries forward.
    summarized = piTurn.compactions.at(-1)?.summarizedMessages ?? summarized;
    let blocks = blocksFromRequest(piTurn.call.body, { summarizedMessages: summarized });
    let replay;
    if (entry.replays !== null) {
      const earlier = turns[entry.replays - 1];
      ({ blocks, replay } = replayAgainst(
        earlier.pi.blocks,
        blocks,
        `Pi's request at turn ${entry.replays}, before the process was stopped`,
      ));
    }
    const window = scenario.models[piTurn.call.body.model].contextWindow;
    const warnings = [
      ...piTurn.rejected,
      ...(piTurn.answered ? [] : piTurn.call.status === 400 ? [piTurn.call] : []),
    ].map((call) => rejection(call, window));

    const snapshot = JSON.parse(snapshotBytes.toString("utf8"));
    const annotations = (scenario.annotations ?? [])
      .filter((annotation) => annotation.turn === index + 1)
      .map((annotation) => {
        const id = `obs:${annotation.toolUseId}`;
        const item = snapshot.batches
          .flatMap((batch) => batch.items)
          .find((candidate) => candidate.id === id);
        const start = item?.body.indexOf(annotation.text) ?? -1;
        const piBlock = blocks.findIndex(
          (block) =>
            block.group === "tool_results" && block.text.indexOf(annotation.text) === start,
        );
        if (start < 0 || piBlock < 0) {
          throw new Error(
            `${scenario.id} turn ${index + 1}: the annotated text was not found on both sides.`,
          );
        }
        return {
          kind: annotation.kind,
          note: annotation.note,
          text: annotation.text,
          cwaItemId: id,
          piBlock,
          start,
          end: start + annotation.text.length,
        };
      });

    const fault = faults.find((candidate) => candidate.afterTurn === index + 1);
    const marker = refused
      ? "refusal"
      : fault
        ? "crash"
        : piTurn.compactions.length > 0
          ? "compaction"
          : annotations.some((annotation) => annotation.kind === "injection")
            ? "injection"
            : null;
    const output = (reply, verdict) =>
      step.modelOutput && reply?.text
        ? { text: reply.text, ...verdict, provenance: "scripted" }
        : null;

    turns.push({
      index: index + 1,
      title: step.title,
      marker,
      ...(entry.replays !== null ? { replaysTurn: entry.replays } : {}),
      pi: {
        provenance: "recorded",
        blocks,
        events: piTurn.compactions.map((event) => ({
          kind: "compaction",
          ...(event.summarizedMessages ? { summarizedMessages: event.summarizedMessages } : {}),
        })),
        warnings,
        modelOutput: output(piTurn.call.reply, step.modelOutput?.pi),
        ...(replay ? { replay } : {}),
        request: piTurn.call.body,
      },
      cwa: {
        outcome: refused ? "refused" : "assembled",
        snapshot,
        trace,
        payload: refused
          ? null
          : {
              encoding: "utf-8",
              bytes: payload.length,
              sha256: sha256(payload),
              text: payload.toString("utf8"),
            },
        assemblerResults,
        modelOutput: output(cwaCall?.reply, step.modelOutput?.cwa),
        ...(request ? { request } : {}),
      },
      annotations,
    });
  });
  if (sent.length > 0)
    throw new Error(
      `${scenario.id}: the server received ${sent.length} requests no turn accounts for.`,
    );

  const model = Object.values(scenario.models)[0];
  const run = {
    format: "context-lens.run",
    version: "0.2.1",
    provenance: {
      cwa: {
        kind: "recorded",
        spec: spec.spec,
        specRepository: spec.repository,
        specCommit: spec.commit,
        note: `Each snapshot was frozen by an extension running inside Pi, from the request Pi had built for that call. The four assemblers then assembled each stored snapshot in separate processes, at the commits listed under assemblers.`,
      },
      pi: {
        kind: "recorded",
        package: pi.runtime.package,
        version: pi.runtime.version,
        note: `Every request is the body the scripted model's server received from ${pi.runtime.package} ${pi.runtime.version}. The scenario ran twice from the same repository state: once without the extension and once with it. ${scenario.piNote}`,
      },
      model: {
        kind: "scripted",
        name: model.name,
        note: "A local server returned fixed replies in the Anthropic Messages format. Both runs got the same replies, except on a turn that shows two model outputs. The server reports input tokens as UTF-8 bytes divided by 4 and rejects a request larger than the model's context window.",
      },
    },
    scenario: {
      id: scenario.id,
      title: scenario.title,
      summary: scenario.summary,
      payoff: scenario.payoff,
      estimatedSeconds: scenario.estimatedSeconds,
      recordedAt,
      staged: true,
    },
    assemblers: assemblers.map(({ command: _command, ...assembler }) => assembler),
    faults,
    turns,
  };
  assertNothingPrivate(JSON.stringify(run));
  return run;
}
