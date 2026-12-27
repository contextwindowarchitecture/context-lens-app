import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const RECEIPT_PATH = "/receipts/placeholder/1";

test.describe("with JavaScript disabled", () => {
  test.use({ javaScriptEnabled: false });

  test("the landing page shows text in Geist on the canvas background", async ({ page }) => {
    const fontResponse = page.waitForResponse((response) => response.url().endsWith(".woff2"));
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1, name: "Context Lens" })).toBeVisible();
    // --cl-bg-canvas
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(9, 9, 11)");
    await expect(page.locator("body")).toHaveCSS("font-family", /^Geist,/);
    expect((await fontResponse).status()).toBe(200);
  });

  test("a prerendered receipt path is complete static HTML", async ({ page }) => {
    await page.goto(RECEIPT_PATH);

    await expect(page.getByRole("heading", { level: 1, name: "Receipt" })).toBeVisible();
    await expect(page.getByTestId("scenario-id")).toHaveText("placeholder");
    await expect(page.getByTestId("turn")).toHaveText("1");
  });
});

test("pages hydrate without errors and load the Geist font", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  for (const path of ["/", RECEIPT_PATH]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const geistLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.check("14px Geist");
    });
    expect(geistLoaded, path).toBe(true);
  }

  expect(errors).toEqual([]);
});

test("no request leaves the origin", async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on("request", (request) => origins.add(new URL(request.url()).origin));

  for (const path of ["/", RECEIPT_PATH, "/a-path-that-is-not-prerendered"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }

  expect([...origins]).toEqual([baseURL]);
});

test("the landing page has no accessibility violations", async ({ page }) => {
  await page.goto("/");
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
