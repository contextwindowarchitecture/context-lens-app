// Test helpers: the fixture run files as text, through the loader, and with a deliberate defect.
import { readFileSync } from "node:fs";
import { parseRunFile } from "../../app/lib/runfile/load";
import type { RunFile } from "../../app/lib/runfile/types";

export const scenarioIds = ["crash-resume", "overflow", "prompt-injection"] as const;
export type ScenarioId = (typeof scenarioIds)[number];

export function fixtureText(id: ScenarioId): string {
  return readFileSync(new URL(`../../fixtures/${id}.run.json`, import.meta.url), "utf8");
}

export function loadFixture(id: ScenarioId): RunFile {
  const result = parseRunFile(fixtureText(id));
  if (!result.ok) throw new Error(result.error.message);
  return result.run;
}

/** The fixture's text after `edit` changed its parsed form. */
// biome-ignore lint/suspicious/noExplicitAny: the edit breaks the file on purpose
export function brokenFixture(id: ScenarioId, edit: (run: any) => void): string {
  const run = JSON.parse(fixtureText(id));
  edit(run);
  return JSON.stringify(run);
}
