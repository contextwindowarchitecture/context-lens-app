import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const FALLBACK_SCRIPT = 'window.started = "yes";';
const FALLBACK_HTML = `<!DOCTYPE html><html><body><script>${FALLBACK_SCRIPT}</script><script src="/assets/app.js"></script></body></html>`;
const STATIC_HTML = "<!DOCTYPE html><html><body><h1>Static</h1></body></html>";

// Writes a build directory holding the given pages and runs the generator on it.
function run(pages: Record<string, string>) {
  const buildDirectory = mkdtempSync(join(tmpdir(), "build-csp-"));
  for (const [name, html] of Object.entries(pages)) {
    const file = join(buildDirectory, "client", name);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, html);
  }
  const result = spawnSync("node", ["scripts/build-csp.mjs", buildDirectory], { encoding: "utf8" });
  return { ...result, policyFile: join(buildDirectory, "csp", "document-policy.txt") };
}

describe("scripts/build-csp.mjs", () => {
  it("allows the fallback page's inline scripts by hash and nothing else inline", () => {
    const result = run({ "__spa-fallback.html": FALLBACK_HTML, "index.html": STATIC_HTML });
    expect(result.status).toBe(0);

    const policy = readFileSync(result.policyFile, "utf8");
    const hash = createHash("sha256").update(FALLBACK_SCRIPT, "utf8").digest("base64");
    expect(policy).toContain(`script-src 'self' 'sha256-${hash}';`);
    expect(policy).toContain("style-src 'self';");
    expect(policy).not.toContain("unsafe");
  });

  it("fails when a page other than the fallback has an inline script", () => {
    const result = run({
      "__spa-fallback.html": FALLBACK_HTML,
      "receipts/a/1/index.html": "<html><body><script>alert(1)</script></body></html>",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("receipts/a/1/index.html: 1 inline script(s)");
  });

  it("fails when a page has an inline style", () => {
    const result = run({
      "__spa-fallback.html": FALLBACK_HTML,
      "index.html": '<html><body><p style="width: 10%">x</p></body></html>',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("index.html: inline style");
  });

  it("fails when the fallback page is missing", () => {
    const result = run({ "index.html": STATIC_HTML });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("__spa-fallback.html was not found");
  });
});
