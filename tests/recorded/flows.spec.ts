// Flows through the recorded runs that the page tests do not cover: the run view's tabs and
// inspector on a recorded turn, the notice on a narrow window, and where requests go.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { collectErrors, itemRow, openRun, pane } from "../e2e/run-view";
import { recordedRuns } from "./runs";

const HONESTY =
  "Runs use a scripted model by default. CWA is a draft specification. Pi Durable is experimental.";

test("the landing page carries the fixed disclosure, and every run is marked as staged", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText(HONESTY, { exact: true })).toBeVisible();
  for (const run of recordedRuns) {
    expect(run.scenario.staged, run.scenario.id).toBe(true);
    await openRun(page, run.scenario.id);
    await expect(page.getByText("Staged with a scripted model", { exact: true })).toBeVisible();
  }
});

for (const run of recordedRuns) {
  const { id } = run.scenario;

  test(`${id}: the three tabs of every turn render without an error`, async ({ page }) => {
    const errors = collectErrors(page);
    await openRun(page, id);
    for (const turn of run.turns) {
      for (const tab of ["Prompt", "Trace", "Diff"]) {
        await page.goto(`/run/${id}?turn=${turn.index}&tab=${tab.toLowerCase()}`);
        await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
        await expect(pane(page, "Pi")).toBeVisible();
        await expect(pane(page, "CWA")).toBeVisible();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        ).toBe(0);
      }
    }
    expect(errors).toEqual([]);
  });

  const annotated = run.turns.find((turn) =>
    turn.annotations.some((annotation) => annotation.kind === "injection"),
  );
  if (annotated) {
    const itemId =
      annotated.annotations.find((annotation) => annotation.kind === "injection")?.cwaItemId ?? "";

    test(`${id}: the injected text's item is an observation in the inspector`, async ({ page }) => {
      await openRun(page, id, `?turn=${annotated.index}`);
      await itemRow(page, itemId).click();
      await expect(page).toHaveURL(new RegExp(`item=${encodeURIComponent(itemId)}`));
      const inspector = page.getByRole("complementary");
      await expect(inspector).toContainText(itemId);
      await expect(inspector).toContainText("observation");
      await expect(inspector).toContainText("Cannot direct behavior");
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });
  }

  test(`${id}: the run view has no accessibility violations`, async ({ page }) => {
    await openRun(page, id, `?turn=${run.turns.length}`);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
}

test.describe("under 768 pixels wide", () => {
  test.use({ viewport: { width: 767, height: 900 } });

  for (const run of recordedRuns) {
    const last = run.turns.length;
    test(`${run.scenario.id}: the notice links to the receipt of the turn`, async ({ page }) => {
      await page.goto(`/run/${run.scenario.id}?turn=${last}`);
      await expect(page.getByRole("main")).toHaveText(
        "The run view needs a wider screen. Open the receipt for this turn instead.",
      );
      await page.getByRole("link", { name: "Open the receipt for this turn instead." }).click();
      await expect(page).toHaveURL(new RegExp(`/receipts/${run.scenario.id}/${last}$`));
      await expect(page.getByText(`turn ${last} of ${last}`)).toBeVisible();
    });
  }
});

test("no request leaves the site's origin on any page or turn", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const origins = new Set<string>();
  page.on("request", (request) => origins.add(new URL(request.url()).origin));

  const paths = ["/", "/scenarios", "/receipts"];
  for (const run of recordedRuns) {
    for (const turn of run.turns) {
      paths.push(`/receipts/${run.scenario.id}/${turn.index}`);
      paths.push(`/run/${run.scenario.id}?turn=${turn.index}`);
    }
  }
  for (const path of paths) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect([...origins]).toEqual([baseURL]);
});
