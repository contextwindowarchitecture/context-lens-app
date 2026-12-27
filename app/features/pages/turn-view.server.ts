// What the receipt and share pages show of one turn, computed while the site is built.
import { publicOrigin } from "../../../build-mode.ts";
import { receiptPath, shareImagePath } from "../../lib/paths";
import { findTurn, readPayloadText } from "../../lib/runfile/runs.server";
import { agreement, agreementText, runKind, runNote, tokensReadout } from "../run/derive";

/** The loader result of a page about one turn. Throws a 404 response for an unknown turn. */
export function turnView(scenarioId: string | undefined, turnIndex: string | undefined) {
  const { entry, run, turn } = findTurn(scenarioId, turnIndex);
  const { agree, of } = agreement(run, turn);
  return {
    file: entry.file,
    scenario: run.scenario,
    assemblers: run.assemblers,
    provenance: run.provenance,
    turnCount: run.turns.length,
    turn,
    payloadText: readPayloadText(turn),
    kind: runKind(run),
    note: runNote(run),
    tokens: tokensReadout(turn.cwa.trace),
    agreement: agreementText(run, turn),
    allAgree: agree === of,
    pageUrl: `${publicOrigin}${receiptPath(run.scenario.id, turn.index)}`,
    imageUrl: `${publicOrigin}${shareImagePath(run.scenario.id, turn.index)}`,
  };
}

export type TurnViewData = ReturnType<typeof turnView>;
