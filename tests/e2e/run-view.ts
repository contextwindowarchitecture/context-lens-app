// Shared by the run view's browser tests: how a test opens the view and finds its parts.
import { expect, type Locator, type Page } from "@playwright/test";

export const VERIFIED = /^Recomputed here: the payload hashes to the recorded value, and TS /;
export const NOT_REASSEMBLED = "Not re-assembled in this browser.";
export const NOT_RECOMPUTED = /Not recomputed in this session yet\.$/;

/** Errors the page reported: uncaught exceptions and console errors, including policy violations. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

export async function openRun(page: Page, scenarioId: string, search = ""): Promise<void> {
  await page.goto(`/run/${scenarioId}${search}`);
  await expect(page.getByRole("button", { name: "Verify replay" })).toBeVisible();
}

export const pane = (page: Page, name: "Pi" | "CWA"): Locator =>
  page.getByRole("region", { name, exact: true });

export const dock = (page: Page): Locator => page.getByRole("contentinfo");

/** The verify strip's status sentence. */
export const status = (page: Page): Locator => dock(page).locator('[aria-live="polite"]');

export const verifyButton = (page: Page): Locator =>
  page.getByRole("button", { name: "Verify replay" });

/** The timeline button of a turn. */
export const turnButton = (page: Page, index: number): Locator =>
  page
    .getByRole("list", { name: "Timeline" })
    .getByRole("button")
    .nth(index - 1);

export const turnLine = (page: Page, index: number, of: number): Locator =>
  page.getByText(`Turn ${index} of ${of}`, { exact: true });

/** The row of an item in the CWA pane. */
export const itemRow = (page: Page, id: string): Locator =>
  pane(page, "CWA").getByRole("button").filter({ hasText: id });

export const chips = (page: Page): Locator =>
  page.getByRole("list", { name: "Assemblers" }).getByRole("listitem");
