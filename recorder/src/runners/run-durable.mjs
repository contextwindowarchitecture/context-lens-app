// Runs one scenario on Pi Durable against the scripted model, stopping the Pi process where the
// scenario says so and starting it again. Writes `<work>/<side>.capture.json`.
//
// The scripted model lives in this process, so it outlives the Pi process it serves.
//
// Usage: node run-durable.mjs <scenario module> <pi|cwa> <work folder> [--model [options]]
//
// With `--model` the replies come from the endpoint the environment names, not from the scenario,
// and the command of a `bash` call runs in a container (see sandbox.mjs). The options after it
// are `--unpaired` and `--profile-version <n>` (see `runOptions` in shared.mjs).
import { fork } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createSandbox } from "../sandbox.mjs";
import { startScriptedServer } from "../scripted-server.mjs";
import {
  installedPackage,
  isSummaryRequest,
  replySources,
  repositoryChanges,
  runOptions,
  writeRepo,
} from "./shared.mjs";

const [scenarioPath, side, work, replyMode, ...options] = process.argv.slice(2);
const { paired, profile } = runOptions(replyMode, options);
const scenario = (await import(pathToFileURL(scenarioPath).href)).default;
const worker = join(dirname(fileURLToPath(import.meta.url)), "durable-worker.mjs");

const cwd = join(work, "repo");
for (const folder of [cwd, join(work, `${side}-state`), join(work, "cwa-state")]) {
  if (folder.endsWith("cwa-state") && side !== "cwa") continue;
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
}
writeRepo(cwd, scenario.repo);
// A model that is not scripted writes its own commands; the worker runs them in a container.
const sandbox =
  replyMode === "--model" ? createSandbox({ repo: cwd, run: `${scenario.id}-${side}` }) : null;
// The repository was just written again; a command must not start on the folder as it was.
if (sandbox) await sandbox.settle();

let child = null;
const kills = [];
// Tool calls the gate did not let run; the worker reports each one.
const blocked = [];
// Commands that ran in the container; the worker reports each one.
const commands = [];
// Containers a stopped worker left behind, removed before the next one starts.
let left = 0;
// The number of the first request of each prompt the worker submitted, by prompt.
const firstCalls = [];
// Which reply each main request gets, and where the process is stopped: see ledger.mjs.
const { replies, summary } = replySources({
  scenario,
  side,
  work,
  mode: replyMode,
  paired,
});
const server = await startScriptedServer({
  windows: Object.fromEntries(
    Object.entries(scenario.models).map(([id, limits]) => [id, limits.contextWindow]),
  ),
  async reply(body, call, request) {
    if (isSummaryRequest(body)) {
      call.kind = "summary";
      return summary(body, call, request);
    }
    call.kind = "main";
    const answer = await replies.next(body, { call, request });
    call.step = answer.index;
    if (answer.kill) {
      // The request has arrived, so with the extension its snapshot is already stored. The
      // process is stopped before any answer is written.
      kills.push({ afterCall: call.index, at: new Date().toISOString() });
      child.kill("SIGKILL");
      return new Promise(() => {});
    }
    call.from = answer.from;
    return answer.reply;
  },
});

/** Runs the worker to its end. Resolves with the signal that stopped it, or null. */
function runWorker(mode) {
  return new Promise((resolve, reject) => {
    const workerArgs = [scenarioPath, side, work, server.url, mode, String(profile.version)];
    child = fork(worker, sandbox ? [...workerArgs, "--contained"] : workerArgs, {
      stdio: "inherit",
    });
    // The extension runs in the worker; a call it refuses never reaches the server.
    child.on("message", (message) => {
      if (message?.type === "refused") replies.refused();
      if (message?.type === "prompt") {
        // The worker submits the prompt after this answer, so no request of it has arrived.
        firstCalls[message.index] = server.calls.length + 1;
        child.send({ type: "counted" });
      }
      if (message?.type === "blocked") {
        const { tool, input, reason } = message;
        blocked.push({ tool, input, reason, afterCall: server.calls.length });
      }
      if (message?.type === "command") {
        commands.push({ ...message.run, afterCall: server.calls.length });
      }
    });
    child.once("exit", (code, signal) => {
      if (signal === "SIGKILL" || code === 0) resolve(signal);
      else
        reject(new Error(`The Pi Durable process exited with ${code ?? signal} in ${mode} mode.`));
    });
  });
}

let stopped = await runWorker("first");
while (stopped === "SIGKILL") {
  // The stopped worker's command may still run in its container.
  if (sandbox) left += await sandbox.removeAll();
  stopped = await runWorker("resume");
}
if (sandbox) left += await sandbox.removeAll();

writeFileSync(
  join(work, `${side}.capture.json`),
  JSON.stringify({
    side,
    ...(side === "cwa" ? { profile: { id: profile.id, version: profile.version } } : {}),
    runtime: installedPackage("@earendil-works/pi-durable"),
    settings: { retry: { maxRetries: 3 } },
    calls: server.calls,
    events: [],
    hooks: [],
    blocked,
    kills,
    steps: scenario.steps.map((step, index) => ({
      prompt: step.prompt,
      firstCall: firstCalls[index] ?? null,
    })),
    ...(sandbox ? { commands, left, repository: repositoryChanges(cwd, scenario.repo) } : {}),
  }),
);
if (side === "cwa" && existsSync(join(work, "cwa-state"))) {
  cpSync(join(work, "cwa-state"), join(work, "cwa-snapshots"), { recursive: true });
}
await server.close();
process.exit(0);
