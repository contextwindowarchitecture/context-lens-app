import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import {
  chips,
  collectErrors,
  dock,
  itemRow,
  NOT_RECOMPUTED,
  openRun,
  pane,
  status,
  turnButton,
  turnLine,
  VERIFIED,
  verifyButton,
} from "./run-view";
import { extraSlotRun, fixture, largeRun, serveRun } from "./variants";

// The run view in the fixture build, under the Content-Security-Policy the build wrote.

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const overlay = (page: Page) => page.getByRole("alertdialog");
const play = (page: Page) => page.getByRole("button", { name: "Play", exact: true });
const pause = (page: Page) => page.getByRole("button", { name: "Pause", exact: true });

async function expectNoViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

test.describe("the overflow flow", () => {
  test("turn 2 compacts and compresses, turn 4 is refused", async ({ page }) => {
    const errors = collectErrors(page);
    await openRun(page, "overflow");

    await turnButton(page, 2).click();
    await expect(turnLine(page, 2, 4)).toBeVisible();
    await expect(pane(page, "Pi").getByText("Summarized 10 messages")).toBeVisible();
    const compressed = itemRow(page, "obs:call_3");
    await expect(compressed).toContainText("Compressed");
    await expect(compressed).toContainText("Shortened from 4,021 to 77 tokens");
    const excluded = pane(page, "CWA").getByRole("button").filter({ hasText: "over_budget" });
    await expect(excluded).toHaveCount(2);
    await expect(excluded.first()).toContainText("Excluded");

    await turnButton(page, 3).click();
    await expect(turnLine(page, 3, 4)).toBeVisible();

    await turnButton(page, 4).click();
    await expect(turnLine(page, 4, 4)).toBeVisible();
    const refusal = pane(page, "CWA").getByRole("alert");
    await expect(refusal).toContainText("Refused. No payload was sent.");
    await expect(refusal).toContainText("protected_content_over_budget");
    // The bar holds no slot: nothing was placed.
    const bar = page.getByRole("group", { name: "Context window by slot" });
    await expect(bar.getByRole("button")).toHaveCount(0);
    await expect(page.getByText("No payload: refused", { exact: true })).toBeVisible();
    await expect(verifyButton(page)).toBeDisabled();
    await expect(pane(page, "Pi").getByText("Protected content may be cut")).toBeVisible();
    await expect(pane(page, "CWA").getByText("Offered, not rendered")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe("the address", () => {
  test("opens the turn, tab and item it names", async ({ page }) => {
    await openRun(page, "prompt-injection", "?turn=3&tab=prompt&item=obs:call_2");
    await expect(turnLine(page, 3, 4)).toBeVisible();
    await expect(tab(page, "Prompt")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("complementary")).toContainText("obs:call_2");
    // The Prompt tab shows the payload that was sent, with no reason beside Pi's blocks.
    await expect(pane(page, "CWA").getByRole("checkbox", { name: "Raw" })).toBeVisible();
    await expect(pane(page, "Pi").getByText("Reason: Unknown")).toHaveCount(0);
  });

  test("falls back to the defaults for values it does not know", async ({ page }) => {
    await openRun(page, "prompt-injection", "?turn=99&tab=nonsense&item=no-such-item");
    await expect(turnLine(page, 1, 4)).toBeVisible();
    await expect(tab(page, "Trace")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("complementary")).toContainText("Select an item");
  });

  test("Back and Forward step through the turns the user chose", async ({ page }) => {
    await openRun(page, "prompt-injection");
    await turnButton(page, 2).click();
    await turnButton(page, 4).click();
    await expect(page).toHaveURL(/turn=4/);
    await page.goBack();
    await expect(turnLine(page, 2, 4)).toBeVisible();
    await page.goBack();
    await expect(turnLine(page, 1, 4)).toBeVisible();
    await page.goForward();
    await expect(turnLine(page, 2, 4)).toBeVisible();
  });

  test("the receipt link names the turn on screen", async ({ page }) => {
    await openRun(page, "overflow", "?turn=2");
    await expect(dock(page).getByRole("link", { name: "Open receipt" })).toHaveAttribute(
      "href",
      "/receipts/overflow/2",
    );
  });
});

test.describe("selection", () => {
  test("a bar segment selects the first item of its slot and a second press of the row clears it", async ({
    page,
  }) => {
    await openRun(page, "prompt-injection", "?turn=3");
    await page.getByRole("button", { name: /^evidence\.tool_results: / }).click();
    const row = itemRow(page, "obs:call_1");
    await expect(row).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("complementary")).toContainText("bash:ls");
    await row.click();
    await expect(row).toHaveAttribute("aria-pressed", "false");
    await expect(page).not.toHaveURL(/item=/);
  });

  test("the selected row is scrolled into view inside its pane, and the page does not scroll", async ({
    page,
  }) => {
    await serveRun(page, "prompt-injection", largeRun(60, 2000));
    await openRun(page, "prompt-injection", "?turn=3&item=obs:long-log");
    await expect(itemRow(page, "obs:long-log")).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight),
    ).toBe(true);
  });

  test("the inspector collapses to a rail and opens again", async ({ page }) => {
    await openRun(page, "prompt-injection", "?turn=3&item=obs:call_2");
    await page.getByRole("button", { name: "Collapse inspector" }).click();
    await expect(page.getByRole("complementary")).not.toContainText("obs:call_2");
    await expectNoViolations(page);
    await page.getByRole("button", { name: "Expand inspector" }).click();
    await expect(page.getByRole("complementary")).toContainText("obs:call_2");
  });
});

test.describe("playback", () => {
  test("advances a turn per tick, stops on the last turn, and starts again from the first", async ({
    page,
  }) => {
    await openRun(page, "prompt-injection");
    await page.getByRole("combobox", { name: "Playback speed" }).selectOption("2");
    await play(page).click();
    await expect(pause(page)).toBeVisible();
    await expect(turnLine(page, 2, 4)).toBeVisible();
    await expect(turnLine(page, 4, 4)).toBeVisible();
    await expect(play(page)).toBeVisible();
    // Played turns replace the address; they add no history entries.
    await expect(page).toHaveURL(/turn=4/);

    await play(page).click();
    await expect(turnLine(page, 1, 4)).toBeVisible();
    await pause(page).click();
    await expect(play(page)).toBeVisible();
  });

  test("pauses on the turn that has a kill fault", async ({ page }) => {
    await openRun(page, "crash-resume", "?turn=3");
    await page.getByRole("combobox", { name: "Playback speed" }).selectOption("2");
    await play(page).click();
    await expect(turnLine(page, 4, 5)).toBeVisible();
    await expect(play(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Kill process" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });
});

test.describe("the kill overlay", () => {
  test("holds the focus, leaves the workspace inert, and closes only on Restart or a turn change", async ({
    page,
  }) => {
    await openRun(page, "crash-resume", "?turn=4");
    await page.getByRole("button", { name: "Kill process" }).click();
    const restart = overlay(page).getByRole("button", { name: "Restart" });
    await expect(restart).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(restart).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(restart).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(overlay(page)).toBeVisible();

    await expect(page.getByRole("main")).toHaveAttribute("inert", "");
    await expect(verifyButton(page)).toBeDisabled();
    await expect(page.getByRole("button", { name: "Kill process" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expectNoViolations(page);

    await turnButton(page, 2).click();
    await expect(overlay(page)).toHaveCount(0);
    await expect(turnLine(page, 2, 5)).toBeVisible();
    await expect(page.getByRole("main")).not.toHaveAttribute("inert", "");
  });

  test("the replay's Diff tab shows what changed in Pi's request and that CWA's is identical", async ({
    page,
  }) => {
    await openRun(page, "crash-resume", "?turn=5&tab=diff");
    await expect(pane(page, "Pi")).toContainText("Replay differs: 1 line changed");
    await expect(pane(page, "Pi")).toContainText(
      "branch fix/parser, 3 files modified, 1 untracked",
    );
    await expect(pane(page, "CWA")).toContainText("Press Verify replay");
    await expect(pane(page, "CWA")).toContainText("Same digest and hash as turn 4.");
    await verifyButton(page).click();
    await expect(pane(page, "CWA")).toContainText(
      "Re-assembled from the snapshot: identical bytes",
    );
    await expectNoViolations(page);

    // A turn with no replay says so.
    await turnButton(page, 1).click();
    await expect(pane(page, "Pi")).toContainText("No replay of this call was captured for Pi.");
  });
});

test.describe("the keyboard", () => {
  test("a shortcut works from the moment the view appears", async ({ page }) => {
    // Presses Right in the page, in the first microtask after the view is put on screen. A
    // listener attached any later than that would miss it.
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('button[aria-label="Keyboard shortcuts"]')) return;
        observer.disconnect();
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
        );
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    await page.goto("/run/prompt-injection");

    await expect(turnLine(page, 2, 4)).toBeVisible();
    await expect(page).toHaveURL(/\?turn=2$/);
  });

  test("arrows change the turn, Space plays, V verifies, Escape clears the selection", async ({
    page,
  }) => {
    await openRun(page, "prompt-injection");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(turnLine(page, 3, 4)).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(turnLine(page, 2, 4)).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(turnLine(page, 1, 4)).toBeVisible();

    await page.keyboard.press("Space");
    await expect(pause(page)).toBeVisible();
    await page.keyboard.press("Space");
    await expect(play(page)).toBeVisible();

    await page.keyboard.press("v");
    await expect(status(page)).toHaveText(VERIFIED);

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await itemRow(page, "obs:call_2").click();
    await expect(page).toHaveURL(/item=/);
    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/item=/);
    await expect(itemRow(page, "obs:call_2")).toHaveAttribute("aria-pressed", "false");
  });

  test("a key keeps its own meaning where the focus already uses it", async ({ page }) => {
    await openRun(page, "prompt-injection", "?turn=2");

    // In the tab list the arrows move between tabs.
    await tab(page, "Trace").focus();
    await page.keyboard.press("ArrowRight");
    await expect(tab(page, "Diff")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(tab(page, "Trace")).toHaveAttribute("aria-selected", "true");
    await expect(turnLine(page, 2, 4)).toBeVisible();

    // On the handle they move the handle.
    const handle = page.getByRole("separator");
    const before = Number(await handle.getAttribute("aria-valuenow"));
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await expect(handle).toHaveAttribute("aria-valuenow", String(before + 16));
    await expect(turnLine(page, 2, 4)).toBeVisible();

    // In the speed menu they change the speed, and Space on a button presses that button.
    await page.getByRole("combobox", { name: "Playback speed" }).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(turnLine(page, 2, 4)).toBeVisible();
    await page.getByRole("button", { name: "Next turn" }).focus();
    await page.keyboard.press("Space");
    await expect(turnLine(page, 3, 4)).toBeVisible();
    await expect(play(page)).toBeVisible();

    // A shortcut with a modifier key held is not a shortcut. V does nothing on a refused turn.
    await page.keyboard.press("Control+ArrowRight");
    await expect(turnLine(page, 3, 4)).toBeVisible();
    await page.goto("/run/overflow?turn=4");
    await expect(verifyButton(page)).toBeDisabled();
    await page.keyboard.press("v");
    await expect(status(page)).toContainText("There is no payload to hash.");
  });

  test("Tab reaches each part in order, and Enter operates it", async ({ page }) => {
    await openRun(page, "crash-resume", "?turn=4");
    const parts: string[] = [];
    for (let presses = 0; presses < 60; presses++) {
      await page.keyboard.press("Tab");
      const part = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element || element === document.body) return "page";
        const within = (selector: string) => element.closest(selector) !== null;
        if (within("header")) return "top bar";
        if (within('[aria-label="Context window"]')) return "context bar";
        if (within('[role="tablist"]')) return "tabs";
        if (within('[role="separator"]')) return "handle";
        if (within('[role="alertdialog"]')) return "overlay";
        if (within("aside")) return "inspector";
        if (within('[aria-label="Timeline"]')) return "timeline";
        if (within("footer")) return "verify strip";
        const region = element.closest("section[aria-labelledby]");
        return region?.querySelector("h2")?.textContent ?? "unknown";
      });
      if (parts.at(-1) !== part) parts.push(part);
      if (part === "page") break;
    }
    expect(parts).toEqual([
      "top bar",
      "context bar",
      "tabs",
      "Pi",
      "handle",
      "CWA",
      "inspector",
      "timeline",
      "verify strip",
      "page",
    ]);

    // Every control answers to Enter: a timeline turn, a tab, a row, Kill, Restart, Verify.
    await turnButton(page, 3).focus();
    await page.keyboard.press("Enter");
    await expect(turnLine(page, 3, 5)).toBeVisible();
    await tab(page, "Prompt").focus();
    await page.keyboard.press("Enter");
    await expect(tab(page, "Prompt")).toHaveAttribute("aria-selected", "true");
    await tab(page, "Trace").focus();
    await page.keyboard.press("Enter");
    const row = pane(page, "CWA").locator("button[aria-pressed]").first();
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/item=/);
    await turnButton(page, 4).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Kill process" }).focus();
    await page.keyboard.press("Enter");
    await expect(overlay(page).getByRole("button", { name: "Restart" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(turnLine(page, 5, 5)).toBeVisible();
    await expect(status(page)).toHaveText(VERIFIED);
  });

  test("the help button lists the shortcuts", async ({ page }) => {
    await openRun(page, "prompt-injection");
    const help = page.getByRole("button", { name: "Keyboard shortcuts" });
    await help.click();
    await expect(help).toHaveAttribute("aria-expanded", "true");
    for (const text of [
      "Previous turn, next turn",
      "Play or pause",
      "Verify replay",
      "Clear the selection",
    ]) {
      await expect(dock(page).locator("dd", { hasText: text })).toBeVisible();
    }
    await expectNoViolations(page);
    await page.keyboard.press("Escape");
    await expect(help).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("the pane handle", () => {
  test("moves by drag and by key, stops at the narrowest pane, and resets on a double click", async ({
    page,
  }) => {
    await openRun(page, "prompt-injection");
    const handle = page.getByRole("separator");
    const width = async (name: "Pi" | "CWA") => (await pane(page, name).boundingBox())?.width ?? 0;
    const equal = await width("Pi");
    expect(Math.abs(equal - (await width("CWA")))).toBeLessThan(1);

    await handle.focus();
    await page.keyboard.press("ArrowLeft");
    expect(Math.round(equal - (await width("Pi")))).toBe(16);

    // Dragged far past the edge, the left pane stops at its narrowest.
    const box = await handle.boundingBox();
    if (!box) throw new Error("the handle has no box");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(0, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    expect(Math.round(await width("Pi"))).toBe(320);

    await handle.dblclick();
    expect(Math.abs((await width("Pi")) - equal)).toBeLessThan(1);
  });
});

test.describe("load states", () => {
  test("shows progress and placeholders while the file downloads", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/runs/overflow.run.json", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/run/overflow");
    await expect(page.getByRole("progressbar", { name: "Loading run file" })).toBeVisible();
    await expect(page.getByRole("main")).toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Loading run");
    await expectNoViolations(page);
    release();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overflow");
    await expect(page).toHaveTitle("Overflow · Context Lens");
  });

  test("names the field of a file that cannot be read, and loads it again on request", async ({
    page,
  }) => {
    const broken = fixture("overflow");
    delete broken.turns[0].cwa.payload.sha256;
    await serveRun(page, "overflow", broken);
    await page.goto("/run/overflow");
    const panel = page.getByRole("alert");
    await expect(panel).toContainText("This run file could not be read");
    await expect(panel).toContainText("turns[0].cwa.payload");
    await expect(verifyButton(page)).toHaveCount(0);
    await expectNoViolations(page);

    await page.unroute("**/runs/overflow.run.json");
    await page.getByRole("button", { name: "Load the file again" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overflow");
  });

  test("says when no scenario has the id", async ({ page }) => {
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));

    await page.goto("/run/no-such-scenario");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scenario not found");
    await expect(page.getByRole("link", { name: "Choose a scenario" })).toHaveAttribute(
      "href",
      "/scenarios",
    );
    expect(requests).toContain("/runs/no-such-scenario.run.json");
    await expectNoViolations(page);

    // An id that is not a slug names no file, so none is requested.
    requests.length = 0;
    await page.goto("/run/Not%20A%20Slug");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scenario not found");
    expect(requests.filter((path) => path.startsWith("/runs/"))).toEqual([]);
  });
});

test.describe("accessibility of the reference states", () => {
  const states = [
    ["prompt injection, turn 3, an item selected", "prompt-injection", "?turn=3&item=obs:call_2"],
    ["overflow, turn 2", "overflow", "?turn=2"],
    ["overflow, turn 4, refused", "overflow", "?turn=4"],
    ["crash and resume, turn 4", "crash-resume", "?turn=4"],
    ["the Prompt tab", "prompt-injection", "?turn=3&tab=prompt"],
    ["the Prompt tab of a refused turn", "overflow", "?turn=4&tab=prompt"],
  ] as const;
  for (const [name, id, search] of states) {
    test(`${name}: no violations, one h1, no inline style`, async ({ page }) => {
      const errors = collectErrors(page);
      await openRun(page, id, search);
      await expectNoViolations(page);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.locator("[style]")).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }

  test("after verification: no violations", async ({ page }) => {
    await openRun(page, "prompt-injection", "?turn=3");
    await verifyButton(page).click();
    await expect(status(page)).toHaveText(VERIFIED);
    await expectNoViolations(page);
  });
});

test.describe("motion", () => {
  test("the bar's segments change width over the token's duration", async ({ page }) => {
    await openRun(page, "prompt-injection");
    const duration = await page
      .getByRole("group", { name: "Context window by slot" })
      .locator("rect")
      .first()
      .evaluate((rect) => getComputedStyle(rect).transitionDuration);
    expect(duration).toContain("0.22s");
  });

  test.describe("with reduced motion", () => {
    test.use({ contextOptions: { reducedMotion: "reduce" } });

    test("nothing transitions or spins, and the checks do not pause", async ({ page }) => {
      await openRun(page, "prompt-injection", "?turn=3");
      const moving = await page.evaluate(
        () =>
          [...document.querySelectorAll("*")].filter((element) => {
            const style = getComputedStyle(element);
            const seconds = (value: string) =>
              value.split(",").some((part) => parseFloat(part) > 0);
            return seconds(style.transitionDuration) || seconds(style.animationDuration);
          }).length,
      );
      expect(moving).toBe(0);
      expect(
        await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue("--cl-motion-verify-step"),
        ),
      ).toMatch(/^0m?s$/);

      const started = Date.now();
      await verifyButton(page).click();
      await expect(status(page)).toHaveText(VERIFIED);
      // Five checks at 380 ms each would take 1.9 s.
      expect(Date.now() - started).toBeLessThan(1500);
    });
  });
});

test.describe("run files unlike the fixtures", () => {
  test("a slot no fixture places and three assemblers render and verify", async ({ page }) => {
    const errors = collectErrors(page);
    await serveRun(page, "prompt-injection", extraSlotRun());
    await openRun(page, "prompt-injection", "?turn=3&item=doc:style-guide");

    await expect(chips(page)).toHaveCount(3);
    await expect(status(page)).toHaveText(
      "Recorded by 3 assemblers. Not recomputed in this session yet.",
    );
    await expect(
      pane(page, "CWA").getByRole("heading", { level: 3, name: /Knowledge/ }),
    ).toBeVisible();
    await expect(itemRow(page, "doc:style-guide")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /^evidence\.knowledge: / })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("complementary")).toContainText("reference_only");

    await verifyButton(page).click();
    await expect(status(page)).toHaveText(VERIFIED);
    await expect(status(page)).toContainText("PY and RS recorded the same hash.");
    await expectNoViolations(page);
    expect(errors).toEqual([]);
  });

  test("a 2,000-line tool result and 60 more history items stay usable", async ({ page }) => {
    const errors = collectErrors(page);
    await serveRun(page, "prompt-injection", largeRun(60, 2000));
    await openRun(page, "prompt-injection", "?turn=3");

    // The long body is collapsed behind a control that states its length, in both panes.
    const more = "Show the other 1,960 lines of 2,000 lines";
    await expect(pane(page, "Pi").getByText(more)).toBeVisible();
    await expect(pane(page, "Pi").getByText("line 2000: PASSED test_1999")).toBeHidden();
    await tab(page, "Prompt").click();
    await expect(
      pane(page, "CWA")
        .locator("summary")
        .filter({ hasText: /^Show the other [\d,]+ lines of [\d,]+ lines$/, visible: true }),
    ).not.toHaveCount(0);
    await tab(page, "Trace").click();

    // The history group lists every item, and the pane scrolls while the page does not.
    await pane(page, "CWA")
      .getByRole("button", { name: /^History/ })
      .click();
    await expect(
      pane(page, "CWA").getByRole("button").filter({ hasText: "turn:early-" }),
    ).toHaveCount(60);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
      true,
    );

    // Selecting, changing turn and coming back each answer well inside a second.
    const timed = async (act: () => Promise<void>) => {
      const started = Date.now();
      await act();
      return Date.now() - started;
    };
    const select = await timed(async () => {
      await itemRow(page, "turn:early-60").click();
      await expect(page.getByRole("complementary")).toContainText("turn:early-60");
    });
    const away = await timed(async () => {
      await turnButton(page, 4).click();
      await expect(turnLine(page, 4, 4)).toBeVisible();
    });
    const back = await timed(async () => {
      await turnButton(page, 3).click();
      await expect(turnLine(page, 3, 4)).toBeVisible();
    });
    for (const elapsed of [select, away, back]) expect(elapsed).toBeLessThan(1000);

    await verifyButton(page).click();
    await expect(status(page)).toHaveText(VERIFIED);
    expect(errors).toEqual([]);
  });

  test("a list over 200 rows skips rows that are off screen", async ({ page }) => {
    await serveRun(page, "prompt-injection", largeRun(250, 10));
    await openRun(page, "prompt-injection", "?turn=3");
    await pane(page, "CWA")
      .getByRole("button", { name: /^History/ })
      .click();
    const rows = pane(page, "CWA").getByRole("listitem").filter({ hasText: "turn:early-" });
    await expect(rows).toHaveCount(250);
    expect(await rows.last().evaluate((row) => getComputedStyle(row).contentVisibility)).toBe(
      "auto",
    );
    // Pi's request has more than 200 blocks too.
    const block = pane(page, "Pi").getByText("Earlier message 250 of 250.");
    expect(
      await block.evaluate(
        (element) =>
          getComputedStyle(element.parentElement?.parentElement as Element).contentVisibility,
      ),
    ).toBe("auto");
    // A group of ordinary length is laid out in full.
    await openRun(page, "overflow", "?turn=2");
    expect(
      await pane(page, "CWA")
        .getByRole("listitem")
        .first()
        .evaluate((row) => getComputedStyle(row).contentVisibility),
    ).toBe("visible");
  });

  test("text from the run file is shown as text, never as markup", async ({ page }) => {
    const run = fixture("prompt-injection");
    const markup = '<img src="x" onerror="document.title=\'run\'"> [link](https://example.com)';
    run.scenario.title = markup;
    run.scenario.payoff = markup;
    run.turns[0].title = markup;
    run.turns[0].pi.blocks[0].text = `${markup}\n<script>document.title = "run"</script>`;
    await serveRun(page, "prompt-injection", run);
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await openRun(page, "prompt-injection");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(markup);
    await expect(pane(page, "Pi")).toContainText("<script>document.title");
    await expect(page.locator("img")).toHaveCount(0);
    await expect(page.locator('a[href*="example.com"]')).toHaveCount(0);
    await expect(page).toHaveTitle(`${markup} · Context Lens`);
    const origin = new URL(page.url()).origin;
    expect(requests.filter((url) => !url.startsWith(origin))).toEqual([]);
  });
});

test("a turn change discards a running verification", async ({ page }) => {
  await openRun(page, "prompt-injection", "?turn=3");
  await verifyButton(page).click();
  await expect(verifyButton(page)).toBeDisabled();
  await turnButton(page, 2).click();
  await expect(turnLine(page, 2, 4)).toBeVisible();
  await expect(verifyButton(page)).toBeEnabled();
  // Longer than the whole sequence: nothing from the cancelled run arrives.
  await page.waitForTimeout(2500);
  await expect(status(page)).toHaveText(NOT_RECOMPUTED);
  await expect(chips(page).filter({ hasText: "not checked" })).toHaveCount(4);
});
