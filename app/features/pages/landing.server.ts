// The landing page's data, read from the run files while the site is built.
import { publicOrigin } from "../../../build-mode.ts";
import { shareImagePath } from "../../lib/paths";
import { reason } from "../../lib/runfile/contract";
import { readRuns } from "../../lib/runfile/runs.server";
import { agreement, agreementText, runKind } from "../run/derive";
import {
  deterministicTurn,
  firstAssemblerExclusion,
  firstRefusal,
  heroTurn,
  type TurnRef,
} from "./landing-data";

const view = ({ run, turn }: TurnRef) => {
  const { agree, of } = agreement(run, turn);
  return {
    scenarioId: run.scenario.id,
    turnCount: run.turns.length,
    assemblers: run.assemblers,
    kind: runKind(run),
    agreement: agreementText(run, turn),
    allAgree: agree === of,
    turn,
  };
};

/** The hero's turn and the three proofs. Each is null when no run file has a turn that fits its rule. */
export function landingData() {
  const runs = readRuns();
  const hero = heroTurn(runs);
  const deterministic = deterministicTurn(runs);
  const exclusion = firstAssemblerExclusion(runs);
  const refusal = firstRefusal(runs);
  return {
    pageUrl: `${publicOrigin}/`,
    imageUrl: `${publicOrigin}${shareImagePath()}`,
    hero: hero ? view(hero) : null,
    deterministic: deterministic
      ? {
          shorts: deterministic.run.assemblers.map(({ short }) => short),
          hash: deterministic.turn.cwa.trace.result?.hash ?? "",
        }
      : null,
    exclusion: exclusion
      ? { itemId: exclusion.item_id, code: exclusion.reason, rule: reason(exclusion.reason)?.rule }
      : null,
    refusal: refusal
      ? {
          code: refusal.turn.cwa.trace.refused.reason,
          // True when the assembler left no item out before it refused.
          noneShed: !refusal.turn.cwa.trace.excluded.some((row) => row.stage === "assembler"),
        }
      : null,
  };
}

export type LandingData = ReturnType<typeof landingData>;
export type HeroView = NonNullable<LandingData["hero"]>;
