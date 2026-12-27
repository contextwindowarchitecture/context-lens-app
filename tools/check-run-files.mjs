#!/usr/bin/env node
// Checks the invariants a format 0.2 run file must hold beyond what JSON Schema can express.
// No dependencies. Usage: node tools/check-run-files.mjs fixtures/*.run.json
// Options: --require-recorded  fail unless both the CWA and the Pi side were recorded (use for production builds)
// Schema validation is a separate step: the wrapper against schema/run-file.schema.json, each cwa.snapshot and
// cwa.trace against the vendored CWA schemas in schema/cwa/.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const requireRecorded = args.includes("--require-recorded");
const files = args.filter((a) => !a.startsWith("--"));
let failed = 0;

const sha256 = (text) => createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");

function check(file) {
  const errors = [];
  const err = (where, msg) => errors.push(`${where}: ${msg}`);
  const run = JSON.parse(fs.readFileSync(file, "utf8"));
  const base = path.basename(file).replace(/\.run\.json$/, "");
  if (run.scenario.id !== base)
    err("scenario.id", `"${run.scenario.id}" must equal the file name "${base}"`);
  const asmIds = run.assemblers.map((a) => a.id);
  if (new Set(asmIds).size !== asmIds.length) err("assemblers", "duplicate assembler id");
  if (requireRecorded) {
    if (run.provenance.cwa.kind !== "recorded")
      err(
        "provenance.cwa.kind",
        `"${run.provenance.cwa.kind}" is not allowed in a production build`,
      );
    if (run.provenance.pi.kind !== "recorded")
      err("provenance.pi.kind", `"${run.provenance.pi.kind}" is not allowed in a production build`);
  }

  run.turns.forEach((t, n) => {
    const at = `turns[${n}]`;
    if (t.index !== n + 1) err(`${at}.index`, `expected ${n + 1}, found ${t.index}`);
    const { snapshot, trace, payload, assemblerResults } = t.cwa;
    const refused = trace.refused.bool === true;

    if ((t.cwa.outcome === "refused") !== refused)
      err(`${at}.cwa.outcome`, "does not match trace.refused.bool");
    if (trace.context.spec !== run.provenance.cwa.spec)
      err(`${at}.cwa.trace.context.spec`, "differs from provenance.cwa.spec");
    for (const key of ["input", "reserved_output"]) {
      if (trace.budget[key] !== snapshot.budget[key])
        err(`${at}.cwa.trace.budget.${key}`, "differs from the snapshot budget");
    }

    // Every id a trace row names must be offered by the snapshot, as a candidate or as a producer exclusion.
    const candidates = new Map();
    const producerExcluded = new Set();
    for (const b of snapshot.batches) {
      for (const it of b.items) candidates.set(it.id, it);
      for (const ex of b.excluded ?? []) producerExcluded.add(ex.item_id);
    }
    for (const row of trace.included)
      if (!candidates.has(row.item_id))
        err(`${at}.cwa.trace.included`, `"${row.item_id}" is not a candidate in the snapshot`);
    for (const row of trace.compressed) {
      const it = candidates.get(row.item_id);
      if (!it)
        err(`${at}.cwa.trace.compressed`, `"${row.item_id}" is not a candidate in the snapshot`);
      else if (!(it.variants ?? []).some((v) => v.id === row.variant_id))
        err(
          `${at}.cwa.trace.compressed`,
          `"${row.variant_id}" is not a variant of "${row.item_id}"`,
        );
      if (!trace.included.some((i) => i.item_id === row.item_id && i.tokens === row.to))
        err(
          `${at}.cwa.trace.compressed`,
          `"${row.item_id}" has no included row with tokens equal to "to"`,
        );
    }
    for (const row of trace.excluded) {
      if (!candidates.has(row.item_id) && !producerExcluded.has(row.item_id))
        err(
          `${at}.cwa.trace.excluded`,
          `"${row.item_id}" is neither a candidate nor a producer exclusion`,
        );
    }

    if (refused) {
      if (t.marker !== "refusal") err(`${at}.marker`, "a refused turn carries the refusal marker");
      if (payload !== null) err(`${at}.cwa.payload`, "a refused turn has no payload (R-17)");
      if (trace.result !== null || trace.included.length || trace.compressed.length)
        err(
          `${at}.cwa.trace`,
          "a refused trace has result null and no included or compressed rows (R-17)",
        );
      if (!trace.refused.reason) err(`${at}.cwa.trace.refused.reason`, "missing");
    } else {
      if (payload === null) err(`${at}.cwa.payload`, "an assembled turn needs a payload");
      else {
        if (payload.text !== undefined) {
          if (sha256(payload.text) !== payload.sha256)
            err(`${at}.cwa.payload.sha256`, "is not the SHA-256 of payload.text");
          if (Buffer.byteLength(payload.text, "utf8") !== payload.bytes)
            err(`${at}.cwa.payload.bytes`, "is not the byte length of payload.text");
        }
        if (payload.sha256 !== trace.result.hash)
          err(`${at}.cwa.payload.sha256`, "differs from trace.result.hash (R-21)");
      }
      const itemTokens = trace.included.reduce((a, i) => a + i.tokens, 0);
      if (itemTokens > trace.result.input_tokens)
        err(`${at}.cwa.trace.result.input_tokens`, "is less than the sum of included item tokens");
      const margin = trace.budget.margin_percent ?? 0;
      if (Math.ceil((trace.result.input_tokens * (100 + margin)) / 100) > trace.budget.input)
        err(`${at}.cwa.trace`, "assembled but does not fit budget.input with its margin (R-16)");
    }

    // The request Pi sent with the extension carries the payload's texts and nothing else the
    // model reads: one system block per system entry, one tool per tools entry, one message.
    const sent = t.cwa.request;
    if (sent !== undefined) {
      if (refused) err(`${at}.cwa.request`, "is present on a refused turn");
      else if (typeof payload.text === "string") {
        const rendered = JSON.parse(payload.text);
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        if (
          !same(
            (sent.system ?? []).map((b) => b.text),
            rendered.system.map((e) => e.text),
          )
        )
          err(`${at}.cwa.request.system`, "differs from the payload's system entries");
        if (
          !same(
            sent.tools ?? [],
            rendered.tools.map((e) => JSON.parse(e.text)),
          )
        )
          err(`${at}.cwa.request.tools`, "differs from the payload's tools entries");
        const messages = (sent.messages ?? []).map((m) => ({
          role: m.role,
          content:
            typeof m.content === "string" ? m.content : m.content.map((b) => b.text).join(""),
        }));
        const expected = rendered.messages.map((m) => ({ role: m.role, content: m.content }));
        if (!same(messages, expected))
          err(`${at}.cwa.request.messages`, "differs from the payload's message");
      }
    }

    for (const id of asmIds) {
      const r = assemblerResults[id];
      if (!r) {
        err(`${at}.cwa.assemblerResults`, `missing result for assembler "${id}"`);
        continue;
      }
      if (r.snapshotDigest !== trace.context.snapshot_digest)
        err(`${at}.cwa.assemblerResults.${id}.snapshotDigest`, "differs from the reference trace");
      if (refused ? r.refusedReason !== trace.refused.reason : r.hash !== trace.result.hash)
        err(`${at}.cwa.assemblerResults.${id}`, "does not agree with the reference trace");
      if (!r.traceEqualsReference)
        err(`${at}.cwa.assemblerResults.${id}.traceEqualsReference`, "is false");
    }
    for (const id of Object.keys(assemblerResults))
      if (!asmIds.includes(id))
        err(`${at}.cwa.assemblerResults`, `result for undeclared assembler "${id}"`);

    if (t.replaysTurn !== undefined) {
      const src = run.turns[t.replaysTurn - 1];
      if (!src || t.replaysTurn >= t.index) err(`${at}.replaysTurn`, "must name an earlier turn");
      else {
        if (src.cwa.trace.context.snapshot_digest !== trace.context.snapshot_digest)
          err(`${at}.replaysTurn`, "snapshot digest differs from the replayed turn");
        if (src.cwa.payload?.sha256 !== payload?.sha256)
          err(`${at}.replaysTurn`, "payload hash differs from the replayed turn");
      }
    }

    t.annotations.forEach((a, k) => {
      const aat = `${at}.annotations[${k}]`;
      if (a.cwaItemId !== undefined) {
        const it = candidates.get(a.cwaItemId);
        if (!it) err(`${aat}.cwaItemId`, `"${a.cwaItemId}" is not a candidate in the snapshot`);
        else if (it.body.slice(a.start, a.end) !== a.text)
          err(aat, "offsets do not select the annotated text in the item body");
      }
      if (a.piBlock !== undefined) {
        const b = t.pi.blocks[a.piBlock];
        if (!b) err(`${aat}.piBlock`, "no such block");
        else if (b.text.slice(a.start, a.end) !== a.text)
          err(aat, "offsets do not select the annotated text in the Pi block");
      }
    });
  });

  for (const f of run.faults) {
    const max = run.turns.length;
    if (f.afterTurn > max || f.resumeTurn > max)
      err("faults", `turn out of range (file has ${max} turns)`);
    else if (run.turns[f.resumeTurn - 1].replaysTurn !== f.afterTurn)
      err("faults", "the resume turn must declare replaysTurn equal to afterTurn");
  }

  if (errors.length) {
    failed += 1;
    console.error(`FAIL ${file}`);
    for (const e of errors) console.error(`  ${e}`);
  } else {
    console.log(
      `ok   ${file} (${run.turns.length} turns, cwa ${run.provenance.cwa.kind}, pi ${run.provenance.pi.kind})`,
    );
  }
}

if (!files.length) {
  console.error("usage: node tools/check-run-files.mjs [--require-recorded] <file.run.json> [...]");
  process.exit(2);
}
files.forEach(check);
process.exit(failed ? 1 : 0);
