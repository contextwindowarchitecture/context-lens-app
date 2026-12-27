// The static pages: which turns the landing page picks, the recorded-agreement wording, the links
// a page will follow, and what a page renders from hostile or missing run files.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { ErrorPage } from "../../app/features/pages/ErrorPage";
import {
  deterministicTurn,
  firstAssemblerExclusion,
  firstRefusal,
  heroTurn,
} from "../../app/features/pages/landing-data";
import {
  agreement,
  agreementText,
  runKind,
  runNote,
  tokensReadout,
} from "../../app/features/run/derive";
import { runTurnPath, shareImagePath, trustedRepositoryUrl } from "../../app/lib/paths";
import type { RunFile } from "../../app/lib/runfile/types";
import { loadFixture, scenarioIds } from "./fixtures";

const runs = scenarioIds.map(loadFixture);
const [, overflow, injection] = runs as [RunFile, RunFile, RunFile];

/** A copy of the run with one assembler's recorded hash changed on every turn. */
function withMismatch(run: RunFile): RunFile {
  const last = run.assemblers.at(-1)?.id ?? "";
  return {
    ...run,
    turns: run.turns.map((turn) => {
      const result = turn.cwa.assemblerResults[last];
      if (!result?.hash) return turn;
      const assemblerResults = {
        ...turn.cwa.assemblerResults,
        [last]: { ...result, hash: result.hash.split("").reverse().join("") },
      };
      return { ...turn, cwa: { ...turn.cwa, assemblerResults } };
    }),
  };
}

describe("the landing page's turns, chosen by rule", () => {
  it("the hero is the first assembled turn with an injection annotation", () => {
    const hero = heroTurn(runs);
    expect(hero?.run.scenario.id).toBe("prompt-injection");
    expect(hero?.turn.index).toBe(3);
    if (!hero) throw new Error("fixture changed");
    expect(tokensReadout(hero.turn.cwa.trace)).toBe("488 of 8,192 input tokens");
  });

  it("the deterministic proof is the hero's turn while its assemblers agree", () => {
    expect(deterministicTurn(runs)?.turn).toBe(heroTurn(runs)?.turn);
    // With a mismatch on the hero's run, the first agreeing turn of another run.
    const changed = runs.map((run) => (run === injection ? withMismatch(run) : run));
    const fallback = deterministicTurn(changed);
    expect(fallback?.run.scenario.id).toBe("crash-resume");
    expect(fallback?.turn.index).toBe(1);
  });

  it("the explainable proof is the first row the assembler excluded", () => {
    const row = firstAssemblerExclusion(runs);
    expect(row).toMatchObject({ item_id: "obs:call_1", reason: "over_budget", stage: "assembler" });
  });

  it("the safe-by-default proof is the first refused turn", () => {
    const refusal = firstRefusal(runs);
    expect(refusal?.run.scenario.id).toBe("overflow");
    expect(refusal?.turn.cwa.trace.refused.reason).toBe("protected_content_over_budget");
  });

  it("each is null when no run has a turn that fits", () => {
    expect(heroTurn([])).toBeNull();
    expect(deterministicTurn([])).toBeNull();
    expect(firstAssemblerExclusion([])).toBeNull();
    expect(firstRefusal([])).toBeNull();
    const crashOnly = runs.slice(0, 1);
    expect(heroTurn(crashOnly)).toBeNull();
    expect(firstRefusal(crashOnly)).toBeNull();
    expect(deterministicTurn(crashOnly)?.turn.index).toBe(1);
  });
});

describe("recorded agreement", () => {
  it("counts the assemblers that recorded the reference hash", () => {
    const turn = injection.turns[2];
    if (!turn) throw new Error("fixture changed");
    expect(agreement(injection, turn)).toEqual({ agree: 4, of: 4 });
    expect(agreementText(injection, turn)).toBe("4 of 4 assemblers produced identical bytes");

    const changed = withMismatch(injection);
    const changedTurn = changed.turns[2];
    if (!changedTurn) throw new Error("fixture changed");
    expect(agreementText(changed, changedTurn)).toBe("3 of 4 assemblers produced identical bytes");
  });

  it("on a refused turn counts the assemblers that recorded the same reason", () => {
    const turn = overflow.turns[3];
    if (!turn) throw new Error("fixture changed");
    expect(agreementText(overflow, turn)).toBe("All 4 assemblers refused with the same reason.");
  });

  it("names a run by its provenance", () => {
    expect(runKind(injection)).toBe("Fixture");
    expect(runNote(injection)).toBe("Fixture run with a scripted model.");
    const recorded: RunFile = {
      ...injection,
      provenance: {
        ...injection.provenance,
        cwa: { ...injection.provenance.cwa, kind: "recorded" },
        pi: { ...injection.provenance.pi, kind: "recorded" },
      },
    };
    expect(runNote(recorded)).toBe("Recorded run with a scripted model.");
  });
});

describe("paths", () => {
  it("a repository address is a link only inside the CWA organization", () => {
    const inside = "https://github.com/contextwindowarchitecture/contextwindowarchitecture";
    expect(trustedRepositoryUrl(inside)).toBe(inside);
    for (const value of [
      undefined,
      "javascript:alert(1)",
      "http://github.com/contextwindowarchitecture/x",
      "https://github.com/contextwindowarchitecture.evil.example/x",
      "https://github.com/someone-else/contextwindowarchitecture",
      "https://github.com/contextwindowarchitecture/x/../../someone-else/y",
      "https://github.com/contextwindowarchitecture/x?next=//evil.example",
    ]) {
      expect(trustedRepositoryUrl(value), String(value)).toBeUndefined();
    }
  });

  it("builds the run view and share image paths", () => {
    expect(runTurnPath("prompt-injection", 3)).toBe("/run/prompt-injection?turn=3");
    expect(shareImagePath("prompt-injection", 3)).toBe("/og/prompt-injection/3.png");
    expect(shareImagePath()).toBe("/og/landing.png");
  });
});

describe("the pages as built", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  /** The route modules, loaded for a build that reads `mode`'s run directory. */
  async function routes(mode: "fixtures" | "production") {
    vi.resetModules();
    if (mode === "fixtures") vi.stubEnv("CONTEXT_LENS_RUNS", "fixtures");
    return {
      landing: await import("../../app/routes/landing"),
      scenarios: await import("../../app/routes/scenarios"),
      receipts: await import("../../app/routes/receipts"),
      receipt: await import("../../app/routes/receipt"),
    };
  }

  // The route components take more props than these pages read.
  // biome-ignore lint/suspicious/noExplicitAny: only loaderData is used
  const render = (Page: (props: any) => React.ReactNode, loaderData: unknown) =>
    renderToStaticMarkup(<Page loaderData={loaderData} />);

  it("the recorded runs fill every proof on the landing page", async () => {
    const { landing, scenarios } = await routes("production");
    const data = landing.loader();
    expect(data.hero).not.toBeNull();
    expect(data.deterministic?.shorts).toEqual(["PY", "TS", "RS", "GO"]);
    expect(data.exclusion).toMatchObject({ code: "over_budget" });
    expect(data.refusal).not.toBeNull();
    expect(scenarios.loader().scenarios.map((scenario) => scenario.marker)).toEqual([
      "crash",
      "refusal",
      "injection",
    ]);
  });

  it("with no run files, every page builds and says so", async () => {
    // The run directory is relative to the working directory: an empty one has no public/runs.
    const empty = mkdtempSync(join(tmpdir(), "context-lens-empty-"));
    const repository = process.cwd();
    process.chdir(empty);
    onTestFinished(() => {
      process.chdir(repository);
      rmSync(empty, { recursive: true, force: true });
    });
    const { landing, scenarios, receipts } = await routes("production");

    const data = landing.loader();
    expect(data).toMatchObject({ hero: null, deterministic: null, exclusion: null, refusal: null });
    const home = render(landing.default, data);
    expect(home).toContain("See exactly what your agent saw.");
    expect(home).toContain(
      "Runs use a scripted model by default. CWA is a draft specification. Pi Durable is experimental.",
    );
    expect(home).not.toContain("<figure");

    expect(scenarios.loader().scenarios).toEqual([]);
    expect(render(scenarios.default, scenarios.loader())).toContain(
      "No recorded runs are published yet.",
    );
    expect(render(receipts.default, receipts.loader())).toContain(
      "No recorded runs are published yet.",
    );
  });

  it("the picker has one card per index entry", async () => {
    const { scenarios } = await routes("fixtures");
    const data = scenarios.loader();
    expect(data.scenarios.map((scenario) => scenario.id)).toEqual([...scenarioIds]);
    expect(data.scenarios.map((scenario) => scenario.marker)).toEqual([
      "crash",
      "refusal",
      "injection",
    ]);
    const html = render(scenarios.default, data);
    expect(html.match(/<article/g)).toHaveLength(scenarioIds.length);
  });

  it("an unknown turn is a 404", async () => {
    const { receipt } = await routes("fixtures");
    const load = (scenarioId: string, turn: string) =>
      // biome-ignore lint/suspicious/noExplicitAny: the loader reads params only
      receipt.loader({ params: { scenarioId, turn } } as any);
    expect(load("prompt-injection", "3").turn.index).toBe(3);
    for (const [scenarioId, turn] of [
      ["prompt-injection", "9"],
      ["prompt-injection", "03"],
      ["nope", "1"],
      ["../fixtures/overflow", "1"],
    ] as const) {
      expect(() => load(scenarioId, turn), `${scenarioId}/${turn}`).toThrow(Response);
    }
  });

  it("a receipt renders run-file text as text and follows no address from the file", async () => {
    const { receipt } = await routes("fixtures");
    // biome-ignore lint/suspicious/noExplicitAny: the loader reads params only
    const data = receipt.loader({ params: { scenarioId: "prompt-injection", turn: "3" } } as any);
    const hostile = '<img src=x onerror="alert(1)">';
    const html = render(receipt.default, {
      ...data,
      scenario: { ...data.scenario, title: hostile, recordedAt: hostile },
      provenance: {
        ...data.provenance,
        cwa: { ...data.provenance.cwa, spec: hostile, specRepository: "javascript:alert(1)" },
      },
      payloadText: `${hostile}\n[click](javascript:alert(1))`,
    });

    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=");
    expect(html).not.toMatch(/href="javascript:/i);
    // The address is shown as text because it is outside the known organization.
    expect(html).toContain("javascript:alert(1)");
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]);
    expect(hrefs).toEqual(["/", "/run/prompt-injection?turn=3", "/runs/prompt-injection.run.json"]);
  });
});

describe("the error page", () => {
  it("names what is missing and links to both lists", () => {
    const receipt = renderToStaticMarkup(<ErrorPage kind="receipt-not-found" />);
    expect(receipt).toContain("<h1");
    expect(receipt).toContain("Receipt not found");
    expect(receipt).toContain('href="/receipts"');
    expect(receipt).toContain('href="/scenarios"');
    expect(receipt).toContain('<meta name="robots" content="noindex"/>');
    expect(renderToStaticMarkup(<ErrorPage kind="not-found" />)).toContain("Page not found");
  });

  it("shows an error's message only when one is passed, as text", () => {
    expect(renderToStaticMarkup(<ErrorPage kind="failed" />)).not.toContain("boom");
    const html = renderToStaticMarkup(<ErrorPage kind="failed" detail="<b>boom</b>" />);
    expect(html).toContain("This page could not be shown");
    expect(html).toContain("&lt;b&gt;boom&lt;/b&gt;");
  });
});
