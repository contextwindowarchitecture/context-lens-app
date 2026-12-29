// The CWA integration for Pi, as one function of a provider request. For each model call it
// freezes a snapshot, stores it, assembles it, and returns the request to send or a refusal.
// The coding agent and Pi Durable each call it from their own request hook.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assemble } from "@contextwindowarchitecture/assembler";
import { freezeSnapshot, providerRequest } from "./snapshot.mjs";

const decoder = new TextDecoder("utf-8", { fatal: true });
// Millisecond precision: the route ranks tool results by freshness, and items a second apart
// would otherwise tie.
const now = () => new Date().toISOString();

/**
 * `stateDir` holds the stored snapshots and a journal. `models` maps a model id to
 * `{ contextWindow, maxTokens }`. `scope` is the snapshot's scope. `profile` is the placement
 * profile of every snapshot frozen here; left out, it is the recordings' profile.
 *
 * The journal survives the process. A call whose entry is still `pending` when a new process
 * starts was interrupted after its snapshot was stored: the next call assembles that stored
 * snapshot again and freezes nothing new.
 */
export function createCwaExtension({ stateDir, models, scope, onStored, profile }) {
  mkdirSync(stateDir, { recursive: true });
  const journalPath = join(stateDir, "journal.json");
  const journal = existsSync(journalPath)
    ? JSON.parse(readFileSync(journalPath, "utf8"))
    : { calls: [], firstSeen: {} };
  const save = () => writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  const snapshotPath = (call) =>
    join(stateDir, `call-${String(call).padStart(3, "0")}.snapshot.json`);

  // A call left pending by an earlier process.
  let interrupted = journal.calls.find((entry) => entry.status === "pending") ?? null;

  return {
    /** Returns `{ outcome: "assembled", request }` or `{ outcome: "refused", reason }`. */
    async handle(body) {
      const limits = models[body.model];
      if (!limits) throw new Error(`No limits are configured for model ${body.model}.`);

      let entry;
      let snapshot;
      if (interrupted) {
        entry = {
          call: journal.calls.length + 1,
          status: "pending",
          replays: interrupted.call,
          snapshot: interrupted.snapshot,
        };
        interrupted.status = "interrupted";
        interrupted = null;
        snapshot = JSON.parse(readFileSync(join(stateDir, entry.snapshot), "utf8"));
      } else {
        const assemblyTime = now();
        const firstSeen = (key) => {
          journal.firstSeen[key] ??= assemblyTime;
          return journal.firstSeen[key];
        };
        snapshot = freezeSnapshot(body, { limits, scope, assemblyTime, firstSeen, profile });
        const call = journal.calls.length + 1;
        entry = {
          call,
          status: "pending",
          replays: null,
          snapshot: `call-${String(call).padStart(3, "0")}.snapshot.json`,
        };
        writeFileSync(snapshotPath(call), JSON.stringify(snapshot));
      }
      journal.calls.push(entry);
      save();
      // The snapshot is on disk. A process stopped from here on resumes from it.
      await onStored?.(entry);

      const { payload, trace } = assemble(snapshot);
      if (payload === null) {
        entry.status = "refused";
        entry.reason = trace.refused.reason;
        save();
        return { outcome: "refused", reason: trace.refused.reason, call: entry.call };
      }
      const request = providerRequest(decoder.decode(payload), {
        model: body.model,
        maxTokens: limits.maxTokens,
      });
      entry.payloadHash = trace.result.hash;
      save();
      return { outcome: "assembled", request, call: entry.call };
    },
    /** Marks the call answered. A call never marked stays pending and is replayed on restart. */
    answered(call) {
      const entry = journal.calls.find((candidate) => candidate.call === call);
      if (entry && entry.status === "pending") {
        entry.status = "answered";
        save();
      }
    },
  };
}
