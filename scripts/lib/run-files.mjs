// Shared by the run-file scripts: find the run files in a directory, load them through the
// application's loader, and build the index the scenario picker reads.
// The loader is TypeScript with erasable syntax only; Node imports it directly.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseRunFile } from "../../app/lib/runfile/load.ts";

export const RUN_SUFFIX = ".run.json";

/** Paths of the run files in `dir`, sorted by name. Empty when the directory does not exist. */
export function listRunFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(RUN_SUFFIX))
    .sort()
    .map((name) => join(dir, name));
}

/** Loads each file. Returns the valid runs and one message per rejected file. */
export function loadRunFiles(paths) {
  const runs = [];
  const errors = [];
  for (const path of paths) {
    const result = parseRunFile(readFileSync(path, "utf8"));
    if (result.ok) runs.push({ path, run: result.run });
    else errors.push(`${path}: ${result.error.message}`);
  }
  return { runs, errors };
}

/** The text of index.json for these runs. */
export function indexText(runs) {
  const scenarios = runs.map(({ path, run }) => ({
    id: run.scenario.id,
    title: run.scenario.title,
    summary: run.scenario.summary,
    payoff: run.scenario.payoff,
    turns: run.turns.length,
    estimatedSeconds: run.scenario.estimatedSeconds,
    file: basename(path),
  }));
  return `${JSON.stringify({ format: "context-lens.index", version: "0.2.0", scenarios }, null, 1)}\n`;
}
