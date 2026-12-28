import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

// The test server sends the Content-Security-Policy the build wrote, so every
// test here also checks that the page works under it.

const RECEIPT_PATH = "/receipts/prompt-injection/3";
const STATIC_PATHS = ["/", "/scenarios", "/receipts", RECEIPT_PATH];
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

    await expect(
      page.getByRole("heading", { level: 1, name: "See exactly what your agent saw." }),
    ).toBeVisible();
    // --cl-bg-canvas
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(9, 9, 11)");
    await expect(page.locator("body")).toHaveCSS("font-family", /^Geist,/);
    expect((await fontResponse).status()).toBe(200);
  });

  test("a prerendered receipt path is complete static HTML", async ({ page, request }) => {
    const run = await (await request.get("/runs/prompt-injection.run.json")).json();
    await page.goto(RECEIPT_PATH);

    await expect(page.getByRole("heading", { level: 1, name: "Prompt injection" })).toBeVisible();
    await expect(
      page.getByText(`Receipt · turn 3 of ${run.turns.length} · ${run.scenario.recordedAt}`),
    ).toBeVisible();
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

test("prerendered pages ship no router scripts", async ({ page }) => {
  const errors = collectErrors(page);
  for (const path of STATIC_PATHS) {
    await page.goto(path);
    // A receipt has one script, a file from this origin that wires its copy buttons.
    const sources = await page
      .locator("script")
      .evaluateAll((scripts) => scripts.map((script) => script.getAttribute("src")));
    expect(sources, path).toEqual(
      path === RECEIPT_PATH ? [expect.stringMatching(/^\/assets\/copy-buttons-[\w-]+\.js$/)] : [],
    );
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
  for (const path of [...STATIC_PATHS, RUN_PATH]) {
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

  for (const path of [...STATIC_PATHS, RUN_PATH]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }

  expect([...origins]).toEqual([baseURL]);
});

for (const path of [...STATIC_PATHS, "/receipts/overflow/4"]) {
  test(`${path} has no accessibility violations`, async ({ page }) => {
    await page.goto(path);
    // The landing page's one moving row is stopped first, so the check never reads it mid-fade.
    const pause = page.getByRole("checkbox", { name: "Pause motion" });
    if ((await pause.count()) > 0) await pause.check();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
}
