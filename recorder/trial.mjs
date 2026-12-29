#!/usr/bin/env node
// Runs one scenario with a model that is not scripted and writes a report of what happened.
// It writes no run file, and nothing into the repository.
//
// Usage: node recorder/trial.mjs <scenario id> [--unpaired] [--profile-version <n>] [--out <folder>]
//
// By default the run without the extension is given the replies the other run got (see
// src/ledger.mjs). With --unpaired it asks the endpoint on every main call, so the trial sends up
// to twice the requests. With --profile-version the extension places its parts by that version of
// the profile (see src/cwa/registry.mjs); left out, it is the version the recordings use.
//
// The environment names the model (see src/model-forwarder.mjs):
//   CONTEXT_LENS_MODEL_URL         the endpoint's base address; it speaks the Anthropic Messages format
//   CONTEXT_LENS_MODEL             the endpoint's model id
//   CONTEXT_LENS_MODEL_KEY         a key, sent as x-api-key; or
//   CONTEXT_LENS_MODEL_TOKEN       a token, sent as a bearer credential
//   CONTEXT_LENS_MODEL_MAX_TOKENS  optional: replaces the output limit of each request
//   CONTEXT_LENS_MODEL_LIMIT       optional: requests one run may send (default 24)
//
// Pi gets PATH, TMPDIR, LANG and LC_ALL and no other variable. The command of a `bash` call runs
// in a container (see src/sandbox.mjs); the trial checks the container on this machine first and
// does not start when a check fails.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PROFILE, profileOf } from "./src/cwa/registry.mjs";
import { forwarderFromEnv, VARIABLES } from "./src/model-forwarder.mjs";
import { prepareRuntime, RUNNERS, SCENARIOS } from "./src/runtime.mjs";
import { IMAGE, selfTest, TOOL } from "./src/sandbox.mjs";
import { trialLines, trialReport } from "./src/trial-report.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repository = resolve(here, "..");
const args = process.argv.slice(2);
const root = process.env.CONTEXT_LENS_RECORD_ROOT ?? "/tmp/context-lens-recorder";

function stop(message) {
  console.error(message);
  process.exit(2);
}

// The value of an option that takes one, or null when the option is absent.
const WITH_VALUE = ["--out", "--profile-version"];
const optionValue = (name) => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? "") : null);
// A mistyped option must not start a trial of another kind.
const unknown = args.find(
  (arg) => arg.startsWith("--") && ![...WITH_VALUE, "--unpaired"].includes(arg),
);
if (unknown) {
  stop(
    `Unknown option ${unknown}. The options are --unpaired, --profile-version <n> and --out <folder>.`,
  );
}
const unpaired = args.includes("--unpaired");
let profile;
try {
  profile = profileOf(optionValue("--profile-version") ?? PROFILE.version);
} catch (error) {
  stop(error.message);
}
const id = args.find(
  (arg, index) => !arg.startsWith("--") && !WITH_VALUE.includes(args[index - 1]),
);
if (!SCENARIOS.includes(id)) stop(`Name one scenario: ${SCENARIOS.join(", ")}.`);
// A trial of another kind has its own default folder, so it leaves the other trials' files in place.
const kind = `${unpaired ? "-unpaired" : ""}${profile === PROFILE ? "" : `-profile-${profile.version}`}`;
const out = resolve(optionValue("--out") ?? join(root, "trial", `${id}${kind}`));
if (!relative(repository, out).startsWith("..")) {
  stop(
    "A trial's files hold a model's output and stay outside the repository: choose another --out.",
  );
}

// Read from a copy: the settings are checked here, and the runners read the credential themselves.
let settings;
try {
  settings = forwarderFromEnv({ ...process.env });
} catch (error) {
  stop(error.message);
}

const runtime = prepareRuntime({ recorder: here, root });
const scenarioPath = join(runtime, "src/scenarios", `${id}.mjs`);
const scenario = (await import(pathToFileURL(join(here, "src/scenarios", `${id}.mjs`)).href))
  .default;
const work = join(root, "work", id);
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

// Nothing is asked of the model before a command in the container is shown to be limited.
const wrong = await selfTest({ folder: work });
if (wrong.length > 0) {
  stop(["The sandbox is not ready, so the trial did not start:", ...wrong].join("\n- "));
}

const env = {};
for (const name of ["PATH", "TMPDIR", "LANG", "LC_ALL", ...Object.values(VARIABLES)]) {
  if (process.env[name] !== undefined) env[name] = process.env[name];
}

console.log(
  `${id}: asking ${settings.model} at ${new URL(settings.url).origin}, at most ${settings.limit} requests a run. No run file is written.`,
);
console.log(`${id}: commands run in a ${TOOL} container of ${IMAGE}`);
if (unpaired) {
  console.log(`${id}: unpaired, so Pi alone asks the endpoint on every main call`);
}
if (profile !== PROFILE) {
  const slots = profile.placement.map((placed) => placed.slot).join(", ");
  console.log(`${id}: the extension uses version ${profile.version} of its profile: ${slots}`);
}
let failed = false;
// The run with the extension goes first: in a paired trial its replies are the ones both runs get.
for (const side of ["cwa", "pi"]) {
  console.log(`${id}: running Pi ${side === "pi" ? "alone" : "with the extension"}`);
  const runner = join(runtime, "src/runners", RUNNERS[scenario.runtime]);
  const runnerArgs = [
    runner,
    scenarioPath,
    side,
    work,
    "--model",
    ...(unpaired ? ["--unpaired"] : []),
    "--profile-version",
    String(profile.version),
  ];
  const result = spawnSync("node", runnerArgs, {
    cwd: runtime,
    env,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    console.error(`${id}: the run exited with ${result.status ?? result.signal}.`);
    failed = true;
    break;
  }
}

const read = (name) => {
  const path = join(work, name);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
};
const report = trialReport({
  scenario,
  settings,
  sandbox: { tool: TOOL, image: IMAGE },
  paired: !unpaired,
  cwa: read("cwa.capture.json"),
  pi: read("pi.capture.json"),
  ledger: read("replies.json"),
  finishedAt: `${new Date().toISOString().slice(0, 19)}Z`,
});

// The work folder is emptied by the next recording, so the trial's files are copied out of it.
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "report.json"), `${JSON.stringify(report, null, 1)}\n`);
for (const name of ["cwa.capture.json", "pi.capture.json", "replies.json"]) {
  if (existsSync(join(work, name))) cpSync(join(work, name), join(out, name));
}
console.log(trialLines(report).join("\n"));
console.log(`\nReport: ${join(out, "report.json")}`);
// 1 when a run did not finish or a request failed, whatever else the report says.
process.exit(failed || report.totals.failed > 0 ? 1 : 0);
