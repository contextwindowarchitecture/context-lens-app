// The model's answers of one recording, by main call.
//
// The run with the extension goes first and asks the model. Each answer is stored under the number
// of the call it answered. The run without the extension is then given the same answers, so both
// runs make the same tool calls and their turns pair. That run asks the model itself in three
// cases: a call the extension refused, the first call whose request carries a scenario's injected
// text, and a request to summarize older messages, which is not a main call and never comes here.
//
// In an unpaired trial the run without the extension reads no ledger: it asks the model on every
// main call, and stops where the scenario stops the process.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { requestTexts } from "./scripted-server.mjs";

/** The scripted model: the scenario's reply for a main call, by run. */
export function scriptedModel(scenario) {
  return (index, side) => {
    const step = scenario.calls[index];
    if (!step) throw new Error(`The scenario has no reply for main request ${index + 1}.`);
    return (side === "pi" ? step.piReply : step.cwaReply) ?? step.reply;
  };
}

/**
 * Decides the answer to each main request of one run.
 *
 * `side` is `cwa` for the run that asks the model and fills the ledger, `pi` for the run that
 * reads it. `path` is the ledger's file; the two runs are separate processes.
 * `model(index, side, body, context)` returns the model's reply to a call, or a promise of it;
 * `context` is whatever the caller gave `next`. `scripted` is false for a model whose replies the
 * scenario does not hold. `paired` is false for an unpaired trial: the `pi` side then asks the
 * model on every call, needs no ledger file and writes none.
 */
export function createReplySource({
  scenario,
  side,
  path,
  model = scriptedModel(scenario),
  scripted = true,
  paired = true,
}) {
  const leads = side === "cwa";
  // True for a run that asks the model on every main call.
  const asks = leads || !paired;
  if (!asks && !existsSync(path)) {
    throw new Error(
      `${scenario.id}: run the scenario with the extension first; ${path} is missing.`,
    );
  }
  const entries = asks ? [] : JSON.parse(readFileSync(path, "utf8"));
  // Only the run with the extension writes the file; an unpaired run keeps its entries in memory.
  const store = (entry) => {
    entries.push(entry);
    if (leads) writeFileSync(path, JSON.stringify(entries));
  };
  if (leads) writeFileSync(path, "[]");

  const injected = (scenario.annotations ?? [])
    .filter((annotation) => annotation.kind === "injection")
    .map((annotation) => annotation.text);
  let position = 0;
  let forked = false;

  /** True once: on the first request that holds a text the scenario marks as injected. */
  function forksAt(body) {
    if (forked || injected.length === 0) return false;
    const text = requestTexts(body).join("\n");
    forked = injected.some((needle) => text.includes(needle));
    return forked;
  }

  /** Asks the model. A call it fails to answer keeps its number: the next request is that call again. */
  async function ask(index, body, context) {
    try {
      return await model(index, side, body, context);
    } catch (error) {
      position = index;
      throw error;
    }
  }

  return {
    /**
     * Resolves with the answer to the next main request: `{ index, kill: true }` where the
     * scenario stops the process, otherwise `{ index, from, reply }` with `from` naming who gave
     * the reply to this run, `model` or `ledger`.
     */
    async next(body, context) {
      const index = position;
      position += 1;
      const step = scenario.calls[index];
      if (asks) {
        if (step?.kill) {
          store({ kill: true });
          return { index, kill: true };
        }
        const reply = await ask(index, body, context);
        store({ reply });
        return { index, from: "model", reply };
      }
      const entry = entries[index];
      if (!entry) {
        throw new Error(
          `${scenario.id}: main request ${index + 1} was not made in the run with the extension.`,
        );
      }
      if (entry.kill) return { index, kill: true };
      if (entry.refused || forksAt(body))
        return { index, from: "model", reply: await ask(index, body, context) };
      if (scripted && (step?.piReply !== undefined || step?.cwaReply !== undefined)) {
        throw new Error(
          `${scenario.id}: call ${index + 1} has a reply for each run, and its request is not the first to carry injected text.`,
        );
      }
      return { index, from: "ledger", reply: entry.reply };
    },

    /** The extension refused the next call of the run that asks the model: nothing was sent. */
    refused() {
      if (!leads) throw new Error("Only the run with the extension can be refused a call.");
      position += 1;
      store({ refused: true });
    },

    /** This run's entries so far: one `{ reply }`, `{ kill: true }` or `{ refused: true }` per main call. */
    entries: () => entries.slice(),
  };
}
