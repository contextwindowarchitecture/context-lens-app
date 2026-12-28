import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const FALLBACK_SCRIPT = 'window.started = "yes";';
const FALLBACK_HTML = `<!DOCTYPE html><html><body><script>${FALLBACK_SCRIPT}</script><script src="/assets/app.js"></script></body></html>`;
const STATIC_HTML = "<!DOCTYPE html><html><body><h1>Static</h1></body></html>";

const WORKER = { "assets/verify-worker-Ab1_c-D2.js": "self.onmessage = () => {};" };

// Writes a build directory holding the given files and runs the generator on it.
function run(pages: Record<string, string>, assets: Record<string, string> = WORKER) {
  const buildDirectory = mkdtempSync(join(tmpdir(), "build-csp-"));
  for (const [name, html] of Object.entries({ ...pages, ...assets })) {
    const file = join(buildDirectory, "client", name);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, html);
  }
  const result = spawnSync("node", ["scripts/build-csp.mjs", buildDirectory], { encoding: "utf8" });
  return {
    ...result,
    policyFile: join(buildDirectory, "csp", "document-policy.txt"),
    workerPolicyFile: join(buildDirectory, "csp", "worker-policy.txt"),
    nginxPolicyFile: join(buildDirectory, "csp", "nginx-policy.conf"),
  };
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

  it("writes a separate policy for the verification worker, the only one that allows eval", () => {
    const result = run({ "__spa-fallback.html": FALLBACK_HTML });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("assets/verify-worker-Ab1_c-D2.js");
    expect(readFileSync(result.workerPolicyFile, "utf8")).toBe(
      "default-src 'none'; script-src 'self' 'unsafe-eval'\n",
    );
    expect(readFileSync(result.policyFile, "utf8")).not.toContain("unsafe-eval");
  });

  it("writes both policies as an nginx map keyed by the request path", () => {
    const result = run({ "__spa-fallback.html": FALLBACK_HTML });
    expect(result.status).toBe(0);
    const documentPolicy = readFileSync(result.policyFile, "utf8").trim();
    expect(readFileSync(result.nginxPolicyFile, "utf8")).toBe(
      [
        "# Written by scripts/build-csp.mjs. Do not edit.",
        "map $uri $csp {",
        `  default "${documentPolicy}";`,
        "  \"~^/assets/verify-worker-[\\w-]+\\.js$\" \"default-src 'none'; script-src 'self' 'unsafe-eval'\";",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("fails when the build holds no worker script, or more than one", () => {
    const none = run({ "__spa-fallback.html": FALLBACK_HTML }, {});
    expect(none.status).toBe(1);
    expect(none.stderr).toContain("expected one verification worker script");
    expect(none.stderr).toContain("found 0");

    const two = run(
      { "__spa-fallback.html": FALLBACK_HTML },
      { ...WORKER, "assets/verify-worker-other.js": "" },
    );
    expect(two.status).toBe(1);
    expect(two.stderr).toContain("found 2");
  });

  it("fails when the fallback page is missing", () => {
    const result = run({ "index.html": STATIC_HTML });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("__spa-fallback.html was not found");
  });
});
