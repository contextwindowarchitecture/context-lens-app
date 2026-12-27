// Run files read from disk while the site is built. Prerendered routes call this from their
// loaders; nothing here reaches the browser. A file that fails validation fails the build.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { publicOrigin, runsDirectory } from "../../../build-mode.ts";
import { parseRunFile } from "./load.ts";
import type { RunFile, Turn } from "./types.ts";

export { publicOrigin };

const RUN_SUFFIX = ".run.json";
const INDEX_FORMAT = "context-lens.index";

/** One scenario as the index lists it. */
export interface IndexEntry {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly payoff: string;
  readonly turns: number;
  readonly estimatedSeconds: number;
  readonly file: string;
}

function runFileNames(): string[] {
  if (!existsSync(runsDirectory)) return [];
  return readdirSync(runsDirectory)
    .filter((name) => name.endsWith(RUN_SUFFIX))
    .sort();
}

const isEntry = (value: unknown): value is IndexEntry => {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    ["id", "title", "summary", "payoff", "file"].every((key) => typeof entry[key] === "string") &&
    ["turns", "estimatedSeconds"].every((key) => typeof entry[key] === "number")
  );
};

/**
 * The scenarios of index.json, in its order. A directory with no run files has no scenarios.
 * Throws when run files exist and the index is missing, is not an index, or names another set of
 * files: the picker would otherwise list scenarios that differ from what is served.
 */
export function readIndex(): IndexEntry[] {
  const names = runFileNames();
  if (names.length === 0) return [];
  const path = join(runsDirectory, "index.json");
  if (!existsSync(path))
    throw new Error(`${path}: missing. Write it with scripts/build-index.mjs.`);
  const index: unknown = JSON.parse(readFileSync(path, "utf8"));
  const scenarios = (index as { format?: unknown; scenarios?: unknown }).scenarios;
  if (
    (index as { format?: unknown }).format !== INDEX_FORMAT ||
    !Array.isArray(scenarios) ||
    !scenarios.every(isEntry)
  ) {
    throw new Error(`${path}: is not a ${INDEX_FORMAT} file`);
  }
  const listed = scenarios.map((entry) => entry.file).sort();
  if (listed.join("\n") !== names.join("\n")) {
    throw new Error(`${path}: lists ${listed.join(", ")}; the directory holds ${names.join(", ")}`);
  }
  return scenarios;
}

const cache = new Map<string, RunFile>();

/** The run file of an index entry, validated. */
export function readRun(entry: IndexEntry): RunFile {
  const cached = cache.get(entry.file);
  if (cached) return cached;
  const path = join(runsDirectory, entry.file);
  const result = parseRunFile(readFileSync(path, "utf8"));
  if (!result.ok) throw new Error(`${path}: ${result.error.message}`);
  if (result.run.scenario.id !== entry.id) {
    throw new Error(
      `${path}: scenario.id is ${result.run.scenario.id}; the index says ${entry.id}`,
    );
  }
  cache.set(entry.file, result.run);
  return result.run;
}

/** Every run, in index order. */
export function readRuns(): RunFile[] {
  return readIndex().map(readRun);
}

/** The index entry and run with this scenario id, or undefined. */
export function findScenario(scenarioId: string): { entry: IndexEntry; run: RunFile } | undefined {
  const entry = readIndex().find((candidate) => candidate.id === scenarioId);
  return entry ? { entry, run: readRun(entry) } : undefined;
}

/** One turn of one scenario, for a page whose path names both. Throws a 404 response otherwise. */
export function findTurn(scenarioId: string | undefined, turnIndex: string | undefined) {
  const found = scenarioId === undefined ? undefined : findScenario(scenarioId);
  const turn = found?.run.turns.find((candidate) => String(candidate.index) === turnIndex);
  if (!found || !turn) throw new Response("Not found", { status: 404 });
  return { ...found, turn };
}

/**
 * The stored payload's text: `payload.text`, or the file `payload.href` names. The file must sit
 * inside the run directory. Null on a refused turn, which has no payload.
 */
export function readPayloadText(turn: Turn): string | null {
  const { payload } = turn.cwa;
  if (!payload) return null;
  if (payload.text !== undefined) return payload.text;
  const href = payload.href ?? "";
  const root = resolve(runsDirectory);
  const path = resolve(root, href);
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || !path.startsWith(root + sep)) {
    throw new Error(`payload.href: ${href} is not a file inside ${runsDirectory}`);
  }
  return readFileSync(path, "utf8");
}
