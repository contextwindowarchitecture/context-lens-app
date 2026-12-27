// The recorded run files, read from public/runs. The tests in this folder take every expected
// value from them, so they hold after the scenarios are recorded again.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIRECTORY = "public/runs";

export interface RecordedTurn {
  index: number;
  title: string;
  marker: string | null;
  replaysTurn?: number;
  annotations: { kind: string; cwaItemId: string }[];
  cwa: {
    outcome: "assembled" | "refused";
    trace: {
      context: { snapshot_digest: string };
      result: { hash: string } | null;
      refused: { bool: boolean; reason: string | null };
    };
  };
}

export interface RecordedRun {
  provenance: { cwa: { kind: string }; pi: { kind: string } };
  scenario: { id: string; title: string; staged: boolean };
  assemblers: { id: string; short: string }[];
  faults: { kind: string; afterTurn: number; point: string; resumeTurn: number }[];
  turns: RecordedTurn[];
}

export const recordedRuns: RecordedRun[] = readdirSync(DIRECTORY)
  .filter((name) => name.endsWith(".run.json"))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(DIRECTORY, name), "utf8")));
