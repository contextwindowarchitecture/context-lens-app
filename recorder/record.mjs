#!/usr/bin/env node
// Records the scenarios and writes their run files.
//
// Usage: CWA_SRC=<folder> node recorder/record.mjs [--out public/runs] [--only <scenario id>]
//
// CWA_SRC holds clean checkouts of the specification and the four assemblers, side by side.
// CONTEXT_LENS_RECORD_ROOT is where Pi is installed and run. Pi writes that path into its system
// prompt, so it must not be inside a home folder. Default: /tmp/context-lens-recorder.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { prepareAssemblers } from "./src/assemblers.mjs";
import { buildRunFile } from "./src/build-run-file.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repository = resolve(here, "..");
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at === -1 ? fallback : args[at + 1];
};
const out = resolve(option("--out", join(repository, "public/runs")));
const only = option("--only", null);
const root = process.env.CONTEXT_LENS_RECORD_ROOT ?? "/tmp/context-lens-recorder";
const source = process.env.CWA_SRC;
if (!source) {
  console.error("Set CWA_SRC to the folder that holds the specification and the four assemblers.");
  process.exit(2);
}

const SCENARIOS = ["crash-resume", "overflow", "prompt-injection"];
const RUNNERS = { "coding-agent": "run-coding-agent.mjs", durable: "run-durable.mjs" };

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit", ...options });
  if (result.status !== 0)
    throw new Error(`${command} ${commandArgs.join(" ")} exited with ${result.status}.`);
}

// Pi runs from a copy of the recorder under the record root, with its own install.
const runtime = join(root, "runtime");
mkdirSync(runtime, { recursive: true });
const manifest =
  readFileSync(join(here, "package.json"), "utf8") +
  readFileSync(join(here, "pnpm-lock.yaml"), "utf8");
const stamp = join(runtime, ".installed");
cpSync(join(here, "package.json"), join(runtime, "package.json"));
cpSync(join(here, "pnpm-lock.yaml"), join(runtime, "pnpm-lock.yaml"));
if (!existsSync(stamp) || readFileSync(stamp, "utf8") !== manifest) {
  run("pnpm", ["install", "--frozen-lockfile", "--ignore-scripts"], { cwd: runtime });
  writeFileSync(stamp, manifest);
}
rmSync(join(runtime, "src"), { recursive: true, force: true });
cpSync(join(here, "src"), join(runtime, "src"), { recursive: true });

// The specification commit must be the one the vendored schemas were copied from.
const lock = JSON.parse(readFileSync(join(repository, "schema/cwa/cwa.lock.json"), "utf8"));
const specCheckout = join(source, process.env.CWA_SPEC_DIR ?? "contextwindowarchitecture");
const specCommit = execFileSync("git", ["-C", specCheckout, "rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
if (specCommit !== lock.commit) {
  throw new Error(
    `The specification checkout is at ${specCommit}; the vendored schemas are from ${lock.commit}.`,
  );
}
const spec = { spec: lock.spec, repository: lock.repository, commit: lock.commit };

console.log("Building the four assemblers");
const assemblers = prepareAssemblers({ source, binDir: join(root, "bin") });

mkdirSync(out, { recursive: true });
for (const id of SCENARIOS) {
  if (only && only !== id) continue;
  const scenarioPath = join(runtime, "src/scenarios", `${id}.mjs`);
  const scenario = (await import(pathToFileURL(join(here, "src/scenarios", `${id}.mjs`)).href))
    .default;
  const work = join(root, "work", id);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const recordedAt = `${new Date().toISOString().slice(0, 19)}Z`;
  // The run with the extension goes first: its replies are the ones both runs get.
  for (const side of ["cwa", "pi"]) {
    console.log(`${id}: running Pi ${side === "pi" ? "alone" : "with the extension"}`);
    run(
      "node",
      [join(runtime, "src/runners", RUNNERS[scenario.runtime]), scenarioPath, side, work],
      {
        cwd: runtime,
      },
    );
  }
  const file = buildRunFile({ scenario, work, assemblers, spec, recordedAt });
  writeFileSync(join(out, `${id}.run.json`), `${JSON.stringify(file, null, 1)}\n`);
  console.log(`${id}: ${file.turns.length} turns written`);
}

run("node", [join(repository, "scripts/build-index.mjs"), out]);
run("node", [join(repository, "scripts/check-runs.mjs"), "--require-recorded", out]);
