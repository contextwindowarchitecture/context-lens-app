// Window widths below the drawn 1440: the tablet range of the run view, the notice that replaces
// it under 768 pixels, and the static pages on a phone.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { collectErrors, openRun, verifyButton } from "./run-view";

const NOTICE = "The run view needs a wider screen. Open the receipt for this turn instead.";

/** How far the page scrolls sideways. */
const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("under 768 pixels wide", () => {
  test.use({ viewport: { width: 767, height: 900 } });

  test("the run view is replaced by a notice that links to the turn's receipt", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.goto("/run/prompt-injection?turn=3");
    await expect(page.getByRole("main")).toHaveText(NOTICE);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Prompt injection");
    await expect(verifyButton(page)).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Timeline" })).toHaveCount(0);

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);

    await page.getByRole("link", { name: "Open the receipt for this turn instead." }).click();
    await expect(page).toHaveURL(/\/receipts\/prompt-injection\/3$/);
    await expect(page.getByText("turn 3 of 4")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("an address without a turn links to the first turn's receipt", async ({ page }) => {
    await page.goto("/run/overflow?turn=99");
    await expect(
      page.getByRole("link", { name: "Open the receipt for this turn instead." }),
    ).toHaveAttribute("href", "/receipts/overflow/1");
  });

  test("an unknown scenario keeps its own message", async ({ page }) => {
    await page.goto("/run/nope");
    await expect(page.getByText("No scenario has this id.")).toBeVisible();
    await expect(page.getByText("needs a wider screen")).toHaveCount(0);
  });

  test("shortcuts do nothing while the notice is shown", async ({ page }) => {
    await page.goto("/run/prompt-injection?turn=2");
    await expect(page.getByRole("main")).toHaveText(NOTICE);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("v");
    await expect(page).toHaveURL(/\?turn=2$/);
  });

  test("widening the window shows the run view at the same turn", async ({ page }) => {
    await page.goto("/run/prompt-injection?turn=3");
    await expect(page.getByRole("main")).toHaveText(NOTICE);
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(verifyButton(page)).toBeVisible();
    await expect(page.getByText("Turn 3 of 4", { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 767, height: 900 });
    await expect(page.getByRole("main")).toHaveText(NOTICE);
  });
});

for (const width of [768, 1024, 1279]) {
  test.describe(`run view at ${width} pixels wide`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("is shown whole, with the inspector collapsed", async ({ page }) => {
      const errors = collectErrors(page);
      await openRun(page, "overflow", "?turn=2");
      await expect(page.getByRole("button", { name: "Expand inspector" })).toBeVisible();
      expect(await sidewaysScroll(page)).toBe(0);

      // The title and the staged chip are whole and not covered by the controls.
      const title = page.getByRole("heading", { level: 1 });
      await expect(title).toHaveText("Overflow");
      expect(await title.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      for (const part of [title, page.getByText("Staged with a scripted model")]) {
        const uncovered = await part.evaluate((node) => {
          const box = node.getBoundingClientRect();
          const top = document.elementFromPoint(box.right - 2, box.top + box.height / 2);
          return top !== null && node.contains(top);
        });
        expect(uncovered).toBe(true);
      }
      // At the narrowest supported width the controls are on a row of their own.
      if (width === 768) {
        const titleBox = await title.boundingBox();
        const killBox = await page.getByRole("button", { name: "Kill process" }).boundingBox();
        if (!titleBox || !killBox) throw new Error("the top bar is incomplete");
        expect(killBox.y).toBeGreaterThan(titleBox.y + titleBox.height);
      }

      await verifyButton(page).click();
      await expect(page.getByRole("contentinfo")).toContainText("Recomputed here");
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
      expect(errors).toEqual([]);
    });
  });
}

test.describe("static pages on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of ["/", "/scenarios", "/receipts", "/receipts/overflow/3"]) {
    test(`${path} fits the width`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await sidewaysScroll(page)).toBe(0);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });
  }
});
