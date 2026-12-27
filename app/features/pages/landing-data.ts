// Which turns the landing page shows. Each is chosen by a rule over the run files, in index
// order, so the page names no scenario and follows whatever runs a build ships.
import type { Annotation, ExcludedRow, RunFile, Turn } from "../../lib/runfile/types";
import { agreement } from "../run/derive";

export interface TurnRef {
  readonly run: RunFile;
  readonly turn: Turn;
}

function firstTurn(
  runs: readonly RunFile[],
  test: (turn: Turn, run: RunFile) => boolean,
): TurnRef | null {
  for (const run of runs) {
    const turn = run.turns.find((candidate) => test(candidate, run));
    if (turn) return { run, turn };
  }
  return null;
}

/** An injection annotation that names both a Pi block and a CWA item. */
export function heroAnnotation(turn: Turn): Annotation | undefined {
  return turn.annotations.find(
    (annotation) =>
      annotation.kind === "injection" &&
      annotation.cwaItemId !== undefined &&
      annotation.piBlock !== undefined,
  );
}

/** The hero: the first assembled turn with an injection annotation. */
export function heroTurn(runs: readonly RunFile[]): TurnRef | null {
  return firstTurn(
    runs,
    (turn) => turn.cwa.trace.result !== null && heroAnnotation(turn) !== undefined,
  );
}

/** The "Deterministic" proof: the hero's turn, else the first turn every assembler agrees on. */
export function deterministicTurn(runs: readonly RunFile[]): TurnRef | null {
  const agreed = (turn: Turn, run: RunFile) => {
    const { agree, of } = agreement(run, turn);
    return turn.cwa.trace.result !== null && agree === of;
  };
  const hero = heroTurn(runs);
  return hero && agreed(hero.turn, hero.run) ? hero : firstTurn(runs, agreed);
}

/** The "Explainable" proof: the first row excluded by the assembler, as opposed to a producer. */
export function firstAssemblerExclusion(runs: readonly RunFile[]): ExcludedRow | null {
  for (const run of runs) {
    for (const turn of run.turns) {
      const row = turn.cwa.trace.excluded.find((excluded) => excluded.stage === "assembler");
      if (row) return row;
    }
  }
  return null;
}

/** The "Safe by default" proof: the first refused turn. */
export function firstRefusal(runs: readonly RunFile[]): TurnRef | null {
  return firstTurn(runs, (turn) => turn.cwa.trace.refused.bool);
}
