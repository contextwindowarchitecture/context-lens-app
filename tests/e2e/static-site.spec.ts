import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

// The test server sends the Content-Security-Policy the build wrote, so every
// test here also checks that the page works under it.

const RECEIPT_PATH = "/receipts/placeholder/1";
const RUN_PATH = "/run/prompt-injection";

// Collects script errors and console errors, which include policy violations.
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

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

test("the policy allows inline scripts by hash only", async ({ request }) => {
  const response = await request.get("/");
  const policy = response.headers()["content-security-policy"] ?? "";
  const scriptSources = policy.match(/script-src ([^;]+)/)?.[1]?.split(" ") ?? [];

  expect(scriptSources[0]).toBe("'self'");
  expect(scriptSources.length).toBeGreaterThan(1);
  for (const source of scriptSources.slice(1)) {
    expect(source).toMatch(/^'sha256-[A-Za-z0-9+/]+=*'$/);
  }
  expect(policy).not.toContain("unsafe");
});

test("prerendered pages ship no scripts", async ({ page }) => {
  const errors = collectErrors(page);
  for (const path of ["/", RECEIPT_PATH]) {
    await page.goto(path);
    await expect(page.locator("script"), path).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("a route that is not prerendered renders in the browser under the policy", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto(RUN_PATH);

  await expect(page.getByRole("heading", { level: 1, name: "Prompt injection" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify replay" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("every page loads the Geist font", async ({ page }) => {
  for (const path of ["/", RECEIPT_PATH, RUN_PATH]) {
    await page.goto(path);
    const geistLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.check("14px Geist");
    });
    expect(geistLoaded, path).toBe(true);
  }
});

test("no request leaves the origin", async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on("request", (request) => origins.add(new URL(request.url()).origin));

  for (const path of ["/", RECEIPT_PATH, RUN_PATH]) {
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
