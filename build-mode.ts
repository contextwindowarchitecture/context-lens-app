import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Which run files a build reads, chosen by the CONTEXT_LENS_RUNS environment variable.
//
// unset       Production. Run files come from public/runs and must be recorded.
// "fixtures"  Development and tests. Run files come from fixtures/, the output goes to
//             build-fixtures/, and the /dev/components route exists. Never deployed.
export const fixtureMode = process.env.CONTEXT_LENS_RUNS === "fixtures";

/** The directory the build writes to. */
export const buildDirectory = fixtureMode ? "build-fixtures" : "build";

/** The directory a build reads run files and their index from. */
export const runsDirectory = fixtureMode ? "fixtures" : "public/runs";

/**
 * The origin the site is served from. Share-image addresses in page metadata must be absolute,
 * so the origin is fixed when the site is built. CONTEXT_LENS_ORIGIN overrides it.
 */
export const publicOrigin = (
  process.env.CONTEXT_LENS_ORIGIN ?? "https://context-lens-app.contextwindowarchitecture.io"
).replace(/\/+$/, "");

/**
 * Every turn of every run file in the build's run directory, by scenario id and turn index.
 * The route table and the prerender list are both built from it, before any file is validated.
 */
export function listTurns(): { scenarioId: string; turn: number }[] {
  if (!existsSync(runsDirectory)) return [];
  return readdirSync(runsDirectory)
    .filter((name) => name.endsWith(".run.json"))
    .sort()
    .flatMap((name) => {
      const run = JSON.parse(readFileSync(join(runsDirectory, name), "utf8")) as {
        scenario: { id: string };
        turns: { index: number }[];
      };
      return run.turns.map((turn) => ({ scenarioId: run.scenario.id, turn: turn.index }));
    });
}
