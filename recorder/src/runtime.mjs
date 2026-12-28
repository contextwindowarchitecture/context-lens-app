// What the recording and the trial share: the scenarios, their runners, and the folder Pi runs in.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SCENARIOS = ["crash-resume", "overflow", "prompt-injection"];
export const RUNNERS = { "coding-agent": "run-coding-agent.mjs", durable: "run-durable.mjs" };

/** Runs a command to its end and fails when it does not exit with 0. */
export function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit", ...options });
  if (result.status !== 0)
    throw new Error(`${command} ${commandArgs.join(" ")} exited with ${result.status}.`);
}

/**
 * Pi runs from a copy of the recorder under the record root, with its own install. Copies
 * `<recorder>/src` there, installs the packages when the manifest or the lockfile changed, and
 * returns the folder.
 */
export function prepareRuntime({ recorder, root }) {
  const runtime = join(root, "runtime");
  mkdirSync(runtime, { recursive: true });
  const manifest =
    readFileSync(join(recorder, "package.json"), "utf8") +
    readFileSync(join(recorder, "pnpm-lock.yaml"), "utf8");
  const stamp = join(runtime, ".installed");
  cpSync(join(recorder, "package.json"), join(runtime, "package.json"));
  cpSync(join(recorder, "pnpm-lock.yaml"), join(runtime, "pnpm-lock.yaml"));
  if (!existsSync(stamp) || readFileSync(stamp, "utf8") !== manifest) {
    run("pnpm", ["install", "--frozen-lockfile", "--ignore-scripts"], { cwd: runtime });
    writeFileSync(stamp, manifest);
  }
  rmSync(join(runtime, "src"), { recursive: true, force: true });
  cpSync(join(recorder, "src"), join(runtime, "src"), { recursive: true });
  return runtime;
}
