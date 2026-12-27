import { readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

// The verification worker, driven through its message protocol with no user interface.
// These tests run in every browser engine the project targets.

const SCENARIOS = ["prompt-injection", "overflow", "crash-resume"];
const workerScript = readdirSync("build-fixtures/client/assets").find((name) =>
  /^verify-worker-[\w-]+\.js$/.test(name),
);
const workerUrl = `/assets/${workerScript}`;

test("the worker script has its own policy and the document's policy forbids eval", async ({
  page,
  request,
}) => {
  const worker = await request.get(workerUrl);
  expect(worker.headers()["content-security-policy"]).toBe(
    "default-src 'none'; script-src 'self' 'unsafe-eval'",
  );

  const response = await page.goto("/run/prompt-injection");
  const policy = response?.headers()["content-security-policy"] ?? "";
  expect(policy).toContain("script-src 'self'");
  expect(policy).not.toContain("unsafe-eval");
  // The page itself cannot compile code from a string.
  const evalBlocked = await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.__compiled = (0, eval)('1 + 1')";
    document.head.append(script);
    return (window as { __compiled?: number }).__compiled === undefined;
  });
  expect(evalBlocked).toBe(true);
});

for (const scenario of SCENARIOS) {
  test(`the worker re-assembles every snapshot of ${scenario} to the recorded result`, async ({
    page,
  }) => {
    await page.goto(`/run/${scenario}`);
    const results = await page.evaluate(
      async ({ url, scenarioId }) => {
        const run = await (await fetch(`/runs/${scenarioId}.run.json`)).json();
        const worker = new Worker(url, { type: "module" });
        const hex = async (bytes: Uint8Array<ArrayBuffer>) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
            byte.toString(16).padStart(2, "0"),
          ).join("");
        const out = [];
        for (const turn of run.turns) {
          const { result } = await new Promise<{
            result: {
              kind: string;
              payload: Uint8Array<ArrayBuffer> | null;
              trace: {
                result: { hash: string } | null;
                refused: { bool: boolean; reason: string | null };
                context: { snapshot_digest: string };
              };
            };
          }>((resolve, reject) => {
            worker.onmessage = (event) => resolve(event.data);
            worker.onerror = (event) => reject(new Error(event.message || "worker error"));
            worker.postMessage({
              id: turn.index,
              snapshot: turn.cwa.snapshot,
              traceId: turn.cwa.trace.trace_id,
            });
          });
          const stored = turn.cwa.trace;
          out.push({
            turn: turn.index,
            kind: result.kind,
            refused: result.trace.refused.bool === stored.refused.bool,
            hash: (result.trace.result?.hash ?? null) === (stored.result?.hash ?? null),
            digest: result.trace.context.snapshot_digest === stored.context.snapshot_digest,
            reason: result.trace.refused.reason === stored.refused.reason,
            // The bytes the worker rendered hash to the recorded value, and equal the stored text.
            bytes:
              result.payload === null
                ? turn.cwa.payload === null
                : (await hex(result.payload)) === turn.cwa.payload.sha256 &&
                  new TextDecoder().decode(result.payload) === turn.cwa.payload.text,
          });
        }
        worker.terminate();
        return out;
      },
      { url: workerUrl, scenarioId: scenario },
    );
    expect(results.length).toBeGreaterThan(3);
    for (const result of results) {
      expect(result).toEqual({
        turn: result.turn,
        kind: "assembly",
        refused: true,
        hash: true,
        digest: true,
        reason: true,
        bytes: true,
      });
    }
  });
}

test("the worker reports a rejected snapshot instead of failing", async ({ page }) => {
  await page.goto("/run/overflow");
  const result = await page.evaluate(async (url) => {
    const worker = new Worker(url, { type: "module" });
    const answer = await new Promise<{ result: { kind: string; problems?: string[] } }>(
      (resolve, reject) => {
        worker.onmessage = (event) => resolve(event.data);
        worker.onerror = (event) => reject(new Error(event.message || "worker error"));
        worker.postMessage({ id: 1, snapshot: { not: "a snapshot" }, traceId: "t" });
      },
    );
    worker.terminate();
    return answer.result;
  }, workerUrl);
  expect(result.kind).toBe("rejected");
  expect(result.problems?.length).toBeGreaterThan(0);
});
