// Every turn of every recorded run, in every engine: the run view opens it, the page hashes the
// stored payload, the worker re-assembles the snapshot, and the status line reports the result.
import { expect, test } from "@playwright/test";
import {
  chips,
  collectErrors,
  dock,
  openRun,
  status,
  turnButton,
  turnLine,
  VERIFIED,
  verifyButton,
} from "../e2e/run-view";
import { recordedRuns } from "./runs";

test("three scenarios are published, each recorded on both sides", () => {
  expect(recordedRuns.map((run) => run.scenario.id)).toEqual([
    "crash-resume",
    "overflow",
    "prompt-injection",
  ]);
  for (const run of recordedRuns) {
    expect(run.provenance.cwa.kind).toBe("recorded");
    expect(run.provenance.pi.kind).toBe("recorded");
  }
});

for (const run of recordedRuns) {
  const { id } = run.scenario;
  const count = run.turns.length;

  test.describe(id, () => {
    // Reduced motion sets the minimum time per check to zero.
    test.use({ contextOptions: { reducedMotion: "reduce" } });

    test("every turn opens and verifies", async ({ page }) => {
      test.setTimeout(count * 15_000);
      const errors = collectErrors(page);
      await openRun(page, id);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(run.scenario.title);
      if (run.scenario.staged) {
        await expect(page.getByText("Staged with a scripted model")).toBeVisible();
      }

      for (const turn of run.turns) {
        await turnButton(page, turn.index).click();
        await expect(turnLine(page, turn.index, count)).toBeVisible();
        // The first turn is the default and is left out of the address.
        if (turn.index !== run.turns[0]?.index) {
          await expect(page).toHaveURL(new RegExp(`[?&]turn=${turn.index}(&|$)`));
        }

        if (turn.cwa.outcome === "refused") {
          await expect(status(page)).toHaveText(
            `Refused with ${turn.cwa.trace.refused.reason} by all ${run.assemblers.length} assemblers. There is no payload to hash.`,
          );
          await expect(verifyButton(page)).toBeDisabled();
          continue;
        }

        await verifyButton(page).click();
        await expect(status(page)).toHaveText(VERIFIED);
        if (turn.replaysTurn !== undefined) {
          await expect(status(page)).toContainText(
            `Same digest and hash as turn ${turn.replaysTurn}.`,
          );
        }
        const hash = turn.cwa.trace.result?.hash ?? "";
        await expect(dock(page).getByTitle(hash).first()).toBeVisible();
        await expect(chips(page)).toHaveCount(run.assemblers.length);
      }
      expect(errors).toEqual([]);
    });

    for (const fault of run.faults) {
      test(`kill at turn ${fault.afterTurn}, restart, the replay has the same hash`, async ({
        page,
      }) => {
        const errors = collectErrors(page);
        const killed = run.turns.find((turn) => turn.index === fault.afterTurn);
        if (!killed?.cwa.trace.result) throw new Error("the killed turn has no result");
        await openRun(page, id, `?turn=${fault.afterTurn}`);

        await page.getByRole("button", { name: "Kill process" }).click();
        const overlay = page.getByRole("alertdialog");
        await expect(overlay).toContainText(fault.point);
        await expect(overlay.getByTitle(killed.cwa.trace.context.snapshot_digest)).toBeVisible();

        await overlay.getByRole("button", { name: "Restart" }).click();
        await expect(overlay).toHaveCount(0);
        await expect(turnLine(page, fault.resumeTurn, count)).toBeVisible();
        await expect(status(page)).toHaveText(VERIFIED);
        await expect(status(page)).toContainText(
          `Same digest and hash as turn ${fault.afterTurn}.`,
        );
        await expect(dock(page).getByTitle(killed.cwa.trace.result.hash).first()).toBeVisible();
        expect(errors).toEqual([]);
      });
    }
  });
}
