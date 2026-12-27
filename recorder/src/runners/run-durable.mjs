// Runs one scenario on Pi Durable against the scripted model, stopping the Pi process where the
// scenario says so and starting it again. Writes `<work>/<side>.capture.json`.
//
// The scripted model lives in this process, so it outlives the Pi process it serves.
//
// Usage: node run-durable.mjs <scenario module> <pi|cwa> <work folder>
import { fork } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startScriptedServer } from "../scripted-server.mjs";
import { installedPackage, isSummaryRequest, writeRepo } from "./shared.mjs";

const [scenarioPath, side, work] = process.argv.slice(2);
const scenario = (await import(pathToFileURL(scenarioPath).href)).default;
const worker = join(dirname(fileURLToPath(import.meta.url)), "durable-worker.mjs");

const cwd = join(work, "repo");
for (const folder of [cwd, join(work, `${side}-state`), join(work, "cwa-state")]) {
  if (folder.endsWith("cwa-state") && side !== "cwa") continue;
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
}
writeRepo(cwd, scenario.repo);

let child = null;
let next = 0;
const kills = [];
const server = await startScriptedServer({
  windows: Object.fromEntries(
    Object.entries(scenario.models).map(([id, limits]) => [id, limits.contextWindow]),
  ),
  reply(body, call) {
    if (isSummaryRequest(body)) {
      call.kind = "summary";
      return { text: scenario.compactionSummary };
    }
    call.kind = "main";
    const step = scenario.calls[next];
    if (!step) throw new Error(`The scenario has no reply for main request ${next + 1}.`);
    call.step = next;
    next += 1;
    if (step.kill) {
      // The request has arrived, so with the extension its snapshot is already stored. The
      // process is stopped before any answer is written.
      kills.push({ afterCall: call.index, at: new Date().toISOString() });
      child.kill("SIGKILL");
      return new Promise(() => {});
    }
    return (side === "pi" ? step.piReply : step.cwaReply) ?? step.reply;
  },
});

/** Runs the worker to its end. Resolves with the signal that stopped it, or null. */
function runWorker(mode) {
  return new Promise((resolve, reject) => {
    child = fork(worker, [scenarioPath, side, work, server.url, mode], { stdio: "inherit" });
    child.once("exit", (code, signal) => {
      if (signal === "SIGKILL" || code === 0) resolve(signal);
      else
        reject(new Error(`The Pi Durable process exited with ${code ?? signal} in ${mode} mode.`));
    });
  });
}

let stopped = await runWorker("first");
while (stopped === "SIGKILL") stopped = await runWorker("resume");

writeFileSync(
  join(work, `${side}.capture.json`),
  JSON.stringify({
    side,
    runtime: installedPackage("@earendil-works/pi-durable"),
    settings: { retry: { maxRetries: 3 } },
    calls: server.calls,
    events: [],
    hooks: [],
    kills,
    steps: scenario.steps.map((step) => ({ prompt: step.prompt })),
  }),
);
if (side === "cwa" && existsSync(join(work, "cwa-state"))) {
  cpSync(join(work, "cwa-state"), join(work, "cwa-snapshots"), { recursive: true });
}
await server.close();
process.exit(0);
