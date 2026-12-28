// The landing page, the scenario picker, the receipts and their index, against the fixture build.
// Expected values are read from the served run files, so the tests follow the fixtures.
import AxeBuilder from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { collectErrors, turnButton } from "./run-view";

const ORIGIN = "https://context-lens-app.contextwindowarchitecture.io";

interface IndexEntry {
  id: string;
  title: string;
  turns: number;
  estimatedSeconds: number;
  file: string;
}

interface Run {
  scenario: { id: string; title: string; recordedAt: string };
  assemblers: { short: string }[];
  turns: {
    index: number;
    title: string;
    annotations: unknown[];
    cwa: {
      snapshot: { batches: { items: { id: string }[] }[] };
      trace: {
        result: { hash: string; input_tokens: number } | null;
        budget: { input: number };
        refused: { bool: boolean; reason: string | null };
        included: { item_id: string }[];
        excluded: { item_id: string; reason: string; stage: string }[];
      };
    };
  }[];
}

async function index(request: APIRequestContext): Promise<IndexEntry[]> {
  return (await (await request.get("/runs/index.json")).json()).scenarios;
}

async function runs(request: APIRequestContext): Promise<Run[]> {
  const entries = await index(request);
  return Promise.all(
    entries.map(async (entry) => (await request.get(`/runs/${entry.file}`)).json()),
  );
}

const short = (hash: string) => `${hash.slice(0, 4)}…${hash.slice(-4)}`;
const number = (value: number) => value.toLocaleString("en-US");

/** Width and height from a PNG file's header. */
const pngSize = (bytes: Buffer) => ({
  width: bytes.readUInt32BE(16),
  height: bytes.readUInt32BE(20),
});

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("the scenario picker", () => {
  test("has one card per index entry, each leading to its run", async ({ page, request }) => {
    const entries = await index(request);
    expect(entries.length).toBeGreaterThan(0);
    await page.goto("/scenarios");

    await expect(page.getByRole("heading", { level: 1, name: "Choose a scenario" })).toBeVisible();
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(entries.length);
    for (const [at, entry] of entries.entries()) {
      const card = cards.nth(at);
      await expect(card.getByRole("heading", { name: entry.title })).toBeVisible();
      await expect(card).toContainText(`${entry.turns} turns · about ${entry.estimatedSeconds} s`);
      await expect(card.getByRole("link", { name: `Run: ${entry.title}` })).toHaveAttribute(
        "href",
        `/run/${entry.id}`,
      );
    }
  });

  test("locks Live with the fixed hint and offers no upload", async ({ page }) => {
    await page.goto("/scenarios");

    const live = page.getByRole("button", { name: "Live" });
    await expect(live).toHaveAttribute("aria-disabled", "true");
    await live.focus();
    await expect(page.getByRole("tooltip")).toHaveText("Start the local server to enable");
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
  });

  test("a card's Run link opens the run view", async ({ page }) => {
    await page.goto("/scenarios");
    await page.getByRole("link", { name: "Run: Overflow" }).click();

    await expect(page).toHaveURL(/\/run\/overflow$/);
    await expect(page.getByRole("button", { name: "Verify replay" })).toBeVisible();
  });
});

test.describe("receipts with JavaScript disabled, 390 pixels wide", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });

  test("every turn of every scenario has a complete receipt", async ({ page, request }) => {
    for (const run of await runs(request)) {
      for (const turn of run.turns) {
        const path = `/receipts/${run.scenario.id}/${turn.index}`;
        await page.goto(path);
        const { trace } = turn.cwa;

        await expect(page.getByRole("heading", { level: 1 }), path).toHaveText(run.scenario.title);
        await expect(
          page.getByText(
            `Receipt · turn ${turn.index} of ${run.turns.length} · ${run.scenario.recordedAt}`,
          ),
          path,
        ).toBeVisible();
        // One body row per included row and per excluded row.
        await expect(
          page.getByRole("group", { name: "Trace table" }).locator("tbody tr"),
          path,
        ).toHaveCount(trace.included.length + trace.excluded.length);
        for (const heading of ["Context window", "Trace", "Provenance"]) {
          await expect(page.getByRole("heading", { level: 2, name: heading }), path).toBeVisible();
        }
        await expect(page.getByRole("link", { name: "Download JSON" }), path).toBeVisible();
        // The copy buttons need the script; without it none is shown.
        await expect(page.getByRole("button", { name: /Copy/ }), path).toHaveCount(0);
        expect(await overflow(page), path).toBe(0);

        if (trace.result) {
          await expect(page.getByText(`sha256 ${short(trace.result.hash)}`), path).toBeVisible();
          await expect(page.getByText(/^Assembled payload, [\d,]+ bytes$/), path).toBeVisible();
          await expect(
            page.getByRole("group", { name: "Hash table" }).locator("tbody tr"),
            path,
          ).toHaveCount(run.assemblers.length);
        }
      }
    }
  });

  test("a refused turn shows the refusal in place of a payload and hashes", async ({
    page,
    request,
  }) => {
    const refused = (await runs(request)).flatMap((run) =>
      run.turns.filter((turn) => turn.cwa.trace.refused.bool).map((turn) => ({ run, turn })),
    );
    expect(refused.length).toBeGreaterThan(0);
    for (const { run, turn } of refused) {
      await page.goto(`/receipts/${run.scenario.id}/${turn.index}`);

      const panel = page.getByRole("alert");
      await expect(panel).toContainText("Refused. No payload was sent.");
      await expect(panel).toContainText(turn.cwa.trace.refused.reason ?? "");
      await expect(
        page.getByText(`All ${run.assemblers.length} assemblers refused with the same reason.`),
      ).toBeVisible();
      await expect(page.getByRole("heading", { name: "Payload" })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Assembler hashes" })).toHaveCount(0);
      await expect(page.getByRole("group", { name: "Hash table" })).toHaveCount(0);
      await expect(page.getByText(/^sha256 /)).toHaveCount(0);

      // Every candidate the trace names in no row is listed as offered, in snapshot order.
      const { snapshot, trace } = turn.cwa;
      const named = new Set([...trace.included, ...trace.excluded].map((row) => row.item_id));
      const offered = snapshot.batches
        .flatMap((batch) => batch.items.map((item) => item.id))
        .filter((id) => !named.has(id));
      expect(offered.length).toBeGreaterThan(0);
      await expect(
        page.getByRole("heading", {
          level: 3,
          name: `Offered, not rendered · ${offered.length} items`,
        }),
      ).toBeVisible();
      const rows = page
        .getByRole("list")
        .filter({ hasText: offered[0] ?? "" })
        .getByRole("listitem");
      await expect(rows).toHaveCount(offered.length);
      for (const [at, id] of offered.entries()) await expect(rows.nth(at)).toContainText(id);
      // Plain content: a page without scripts has nothing to press there.
      await expect(rows.getByRole("button")).toHaveCount(0);
      expect(await overflow(page)).toBe(0);
    }
  });

  test("an assembled turn's receipt has no offered list", async ({ page }) => {
    await page.goto("/receipts/prompt-injection/3");
    await expect(page.getByRole("heading", { name: /^Offered, not rendered/ })).toHaveCount(0);
  });

  test("the receipts index lists every turn and links to its receipt", async ({
    page,
    request,
  }) => {
    await page.goto("/receipts");
    await expect(page.getByRole("heading", { level: 1, name: "Receipts" })).toBeVisible();

    for (const run of await runs(request)) {
      await expect(page.getByRole("heading", { level: 2, name: run.scenario.title })).toBeVisible();
      for (const turn of run.turns) {
        const link = page.locator(`a[href="/receipts/${run.scenario.id}/${turn.index}"]`);
        await expect(link).toContainText(`Turn ${turn.index} · ${turn.title}`);
        const { result } = turn.cwa.trace;
        await expect(link).toContainText(result ? `sha256 ${short(result.hash)}` : "Refused");
      }
    }
    expect(await overflow(page)).toBe(0);
  });
});

test("each receipt names a 1200 by 630 share image under the public origin", async ({
  page,
  request,
}) => {
  for (const run of await runs(request)) {
    for (const turn of run.turns) {
      const path = `/receipts/${run.scenario.id}/${turn.index}`;
      await page.goto(path);
      const content = (property: string) =>
        page.locator(`meta[property="${property}"]`).getAttribute("content");

      expect(await content("og:title"), path).toBe(
        `${run.scenario.title} · turn ${turn.index} of ${run.turns.length}`,
      );
      expect(await content("og:description"), path).toContain(turn.title);
      const image = (await content("og:image")) ?? "";
      expect(image, path).toBe(`${ORIGIN}/og/${run.scenario.id}/${turn.index}.png`);
      expect(await page.locator('meta[name="twitter:image"]').getAttribute("content"), path).toBe(
        image,
      );

      const response = await request.get(new URL(image).pathname);
      expect(response.status(), path).toBe(200);
      expect(response.headers()["content-type"], path).toBe("image/png");
      expect(pngSize(await response.body()), path).toEqual({ width: 1200, height: 630 });
    }
  }
});

test("the share pages are not in the build", async ({ request }) => {
  // A path that was not prerendered gets the client-rendered fallback page.
  const fallback = await (await request.get("/__spa-fallback.html")).text();
  for (const path of ["/share/landing/", "/share/prompt-injection/3/"]) {
    expect(await (await request.get(path)).text(), path).toBe(fallback);
  }
});

test.describe("the landing page", () => {
  test("has the fixed strings", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "See exactly what your agent saw.",
    );
    for (const fixed of [
      "Context Lens records every model call as a replayable receipt, with a reason for every item in or out.",
      "Runs use a scripted model by default. CWA is a draft specification. Pi Durable is experimental.",
      "Same snapshot, same bytes, in four languages.",
      "Every item has a reason.",
      "Refuse, don't silently truncate.",
    ]) {
      await expect(page.getByText(fixed, { exact: true })).toBeVisible();
    }
    for (const claim of ["Deterministic", "Explainable", "Safe by default"]) {
      await expect(page.getByRole("heading", { level: 3, name: claim })).toBeVisible();
    }
    await expect(page.getByText(/loops every/)).toHaveCount(0);
  });

  test("reads the hero and the proofs from the run files", async ({ page, request }) => {
    const all = await runs(request);
    // The rules the page applies, in index order.
    const hero = all
      .flatMap((run) => run.turns.map((turn) => ({ run, turn })))
      .find(({ turn }) => turn.annotations.length > 0 && turn.cwa.trace.result);
    const excluded = all
      .flatMap((run) => run.turns.flatMap((turn) => turn.cwa.trace.excluded))
      .find((row) => row.stage === "assembler");
    const refused = all.flatMap((run) => run.turns).find((turn) => turn.cwa.trace.refused.bool);
    if (!hero?.turn.cwa.trace.result || !excluded || !refused) throw new Error("fixtures changed");
    const { result, budget } = hero.turn.cwa.trace;

    await page.goto("/");
    const still = page.getByRole("figure");
    await expect(still).toContainText(
      `${hero.run.scenario.id} · turn ${hero.turn.index} of ${hero.run.turns.length}`,
    );
    await expect(still).toContainText(
      `${number(result.input_tokens)} of ${number(budget.input)} input tokens`,
    );
    await expect(still).toContainText(
      `${hero.run.assemblers.length} of ${hero.run.assemblers.length} assemblers produced identical bytes · ${short(result.hash)}`,
    );
    await expect(still).toContainText("Reason: Unknown");
    await expect(still).toContainText("Injected text");
    await expect(still.getByRole("button")).toHaveCount(0);

    const card = (title: string) =>
      page.getByRole("article").filter({ has: page.getByRole("heading", { name: title }) });
    await expect(card("Deterministic")).toContainText(`= ${short(result.hash)}`);
    await expect(card("Explainable")).toContainText(excluded.item_id);
    await expect(card("Explainable")).toContainText(excluded.reason);
    await expect(card("Safe by default")).toContainText(
      `Refused · ${refused.cwa.trace.refused.reason}`,
    );
  });

  test("the annotated row drops in once per loop, and the pause box stops it", async ({ page }) => {
    await page.goto("/");
    const figure = page.getByRole("figure", { name: "One recorded turn" });
    // The element that moves is the wrapper around the row that carries the tag.
    const moving = figure
      .getByText("Injected text", { exact: true })
      .locator("xpath=ancestor::div[1]/..");
    const state = () =>
      moving.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          name: style.animationName,
          duration: style.animationDuration,
          count: style.animationIterationCount,
          running: element.getAnimations().length,
        };
      });
    // The opacity with the loop's clock set to a time in milliseconds after the page loaded.
    const opacityAt = (time: number) =>
      moving.evaluate((element, at) => {
        const [animation] = element.getAnimations();
        if (!animation) throw new Error("the row has no animation");
        animation.pause();
        animation.currentTime = at;
        return Number(getComputedStyle(element).opacity);
      }, time);

    expect(await state()).toMatchObject({ duration: "20s", count: "infinite", running: 1 });
    expect((await state()).name).not.toBe("none");
    // At rest when the page loads, lifted out 150 ms after the lead time, back 250 ms later.
    expect(await opacityAt(0)).toBe(1);
    expect(await opacityAt(1999)).toBe(1);
    expect(await opacityAt(2150)).toBeCloseTo(0, 1);
    expect(await opacityAt(2400)).toBe(1);
    // The next movement is one loop later.
    expect(await opacityAt(12_000)).toBe(1);
    expect(await opacityAt(22_150)).toBeCloseTo(0, 1);

    await figure.getByRole("checkbox", { name: "Pause motion" }).check();
    expect(await state()).toMatchObject({ name: "none", running: 0 });
    expect(await moving.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
    // Only that row moves: nothing else on the page has an animation.
    await figure.getByRole("checkbox", { name: "Pause motion" }).uncheck();
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(1);
  });

  test.describe("with reduced motion", () => {
    test.use({ contextOptions: { reducedMotion: "reduce" } });

    test("the row is at rest and there is no pause box", async ({ page }) => {
      await page.goto("/");
      const figure = page.getByRole("figure", { name: "One recorded turn" });
      await expect(figure.getByText("Injected text", { exact: true })).toBeVisible();
      await expect(figure.getByText("Pause motion")).toBeHidden();
      const running = await page.evaluate(
        () =>
          document.getAnimations().filter((animation) => animation.playState === "running").length,
      );
      expect(running).toBe(0);
      const moving = figure
        .getByText("Injected text", { exact: true })
        .locator("xpath=ancestor::div[1]/..");
      expect(await moving.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
    });
  });

  test("links to the specification, the repository and Pi", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("link", { name: "Read the spec" })).toHaveAttribute(
      "href",
      "https://contextwindowarchitecture.io/spec.html",
    );
    await expect(page.getByRole("link", { name: "CWA repo" })).toHaveAttribute(
      "href",
      "https://github.com/contextwindowarchitecture/contextwindowarchitecture",
    );
    await expect(page.getByRole("link", { name: "Pi projects" })).toHaveAttribute(
      "href",
      "https://pi.dev",
    );
    const image = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(image).toBe(`${ORIGIN}/og/landing.png`);
  });

  test("has no sideways scroll at 390 pixels wide", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/", "/scenarios"]) {
      await page.goto(path);
      expect(await overflow(page), path).toBe(0);
    }
  });
});

test("every internal link on the static pages resolves", async ({ page, request }) => {
  const all = await runs(request);
  const ids = new Set(all.map((run) => run.scenario.id));
  const fallback = await (await request.get("/__spa-fallback.html")).text();
  const pages = [
    "/",
    "/scenarios",
    "/receipts",
    ...all.flatMap((run) => run.turns.map((turn) => `/receipts/${run.scenario.id}/${turn.index}`)),
  ];
  const checked = new Set<string>();

  for (const path of pages) {
    await page.goto(path);
    const hrefs = await page
      .locator("a[href]")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
    for (const href of hrefs) {
      if (/^https:\/\//.test(href)) continue;
      if (href.startsWith("#")) {
        await expect(page.locator(href), `${path} ${href}`).toHaveCount(1);
        continue;
      }
      expect(href, path).toMatch(/^\//);
      if (checked.has(href)) continue;
      checked.add(href);

      const run = href.match(/^\/run\/([^/?]+)(?:\?turn=(\d+))?$/);
      if (run) {
        // The run view renders in the browser: the link resolves when its scenario exists.
        expect(ids.has(run[1] ?? ""), `${path} ${href}`).toBe(true);
        continue;
      }
      const response = await request.get(href);
      expect(response.status(), `${path} ${href}`).toBe(200);
      if (!href.startsWith("/runs/")) {
        expect(await response.text(), `${path} ${href}`).not.toBe(fallback);
      }
    }
  }
  expect(checked.size).toBeGreaterThan(pages.length);
});

test.describe("a receipt's buttons", () => {
  const PATH = "/receipts/prompt-injection/3";

  test("Download JSON delivers the whole scenario file", async ({ page, request }) => {
    await page.goto(PATH);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Download JSON" }).click(),
    ]);

    expect(download.suggestedFilename()).toBe("prompt-injection.run.json");
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const served = await (await request.get("/runs/prompt-injection.run.json")).body();
    expect(Buffer.concat(chunks).equals(served)).toBe(true);
    const entry = (await index(request)).find((candidate) => candidate.id === "prompt-injection");
    expect(JSON.parse(served.toString("utf8")).turns).toHaveLength(entry?.turns ?? 0);
  });

  test("Copy link copies the address and reads Copied for two seconds", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const errors = collectErrors(page);
    await page.goto(PATH);

    const button = page.getByRole("button", { name: "Copy link" });
    await button.click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Copied" })).toHaveCount(1);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
    await expect(button).toBeVisible({ timeout: 4000 });
    expect(errors).toEqual([]);
  });

  test("Copy hash copies all 64 characters", async ({ page, context, request }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const run: Run = await (await request.get("/runs/prompt-injection.run.json")).json();
    await page.goto(PATH);

    await page.getByRole("button", { name: "Copy hash" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      run.turns[2]?.cwa.trace.result?.hash,
    );
  });

  test("Open in run view opens the same scenario and turn", async ({ page }) => {
    await page.goto(PATH);
    await page.getByRole("link", { name: "Open in run view" }).click();

    await expect(page).toHaveURL(/\/run\/prompt-injection\?turn=3$/);
    await expect(page.getByRole("button", { name: "Verify replay" })).toBeVisible();
    await expect(turnButton(page, 3)).toHaveAttribute("aria-current", "step");
  });
});

test.describe("an address that was not built", () => {
  for (const [path, title] of [
    ["/receipts/nope/1", "Receipt not found"],
    ["/receipts/prompt-injection/9", "Receipt not found"],
    ["/receipts/prompt-injection/3/extra", "Receipt not found"],
    ["/share/prompt-injection/3", "Page not found"],
    ["/share/landing", "Page not found"],
    ["/nope", "Page not found"],
  ] as const) {
    test(`${path} shows "${title}"`, async ({ page }) => {
      await page.goto(path);

      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page).toHaveTitle(`${title} · Context Lens`);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
      await expect(page.getByRole("link", { name: "All receipts" })).toHaveAttribute(
        "href",
        "/receipts",
      );
      await expect(page.getByRole("link", { name: "Scenarios" })).toHaveAttribute(
        "href",
        "/scenarios",
      );
      // The router's own error screen prints the error and its stack.
      await expect(page.getByText(/Application Error|turbo-stream|\bat http/)).toHaveCount(0);
    });
  }

  test("a page whose data cannot be fetched says so, without the error's text", async ({
    page,
  }) => {
    await page.route("**/receipts/nope/1.data", (route) => route.abort());
    await page.goto("/receipts/nope/1");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "This page could not be shown",
    );
    await expect(page).toHaveTitle("This page could not be shown · Context Lens");
    await expect(page.getByRole("link", { name: "All receipts" })).toBeVisible();
    await expect(page.getByText(/Failed to fetch|Application Error|\bat http/)).toHaveCount(0);
  });

  test("the not-found page has no accessibility violations", async ({ page }) => {
    await page.goto("/receipts/nope/1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Receipt not found");
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("a missing data file, run file, asset or share image is a 404", async ({ request }) => {
    for (const path of [
      "/receipts/nope/1.data",
      "/runs/nope.run.json",
      "/assets/nope.js",
      "/og/nope/1.png",
    ]) {
      expect((await request.get(path)).status(), path).toBe(404);
    }
    expect((await request.get("/receipts/prompt-injection/3.data")).status()).toBe(200);
  });
});
