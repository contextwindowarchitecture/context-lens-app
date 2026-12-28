// What the production web server must do, beyond serving the files. These tests run only against
// a server named by CONTEXT_LENS_BASE_URL, such as the container image: the test file server
// sends the policies and the 404s, and none of the cache or transport headers.
import { createHash } from "node:crypto";
import { type APIRequestContext, expect, test } from "@playwright/test";
import { type RecordedRun, recordedRuns } from "./runs";

test.skip(
  !process.env.CONTEXT_LENS_BASE_URL,
  "runs against the production web server; set CONTEXT_LENS_BASE_URL",
);

const WORKER_POLICY = "default-src 'none'; script-src 'self' 'unsafe-eval'";
const first = recordedRuns[0] as RecordedRun;
const RECEIPT = `/receipts/${first.scenario.id}/1`;

/**
 * The policy for every response but the worker's script. Inline scripts are allowed by hash, and
 * only the page that starts the app has any, so the expected hashes are computed from that page
 * as this server sends it.
 */
async function documentPolicy(request: APIRequestContext): Promise<string> {
  const html = await (await request.get(`/run/${first.scenario.id}`)).text();
  const hashes = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes]) => !/\bsrc\s*=/.test(attributes ?? ""))
    .map(
      ([, , text]) =>
        `'sha256-${createHash("sha256")
          .update(text ?? "")
          .digest("base64")}'`,
    );
  expect(hashes.length).toBeGreaterThan(0);
  return [
    "default-src 'self'",
    `script-src ${["'self'", ...[...new Set(hashes)].sort()].join(" ")}`,
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** The headers every response carries, whatever its status. */
function expectSecurityHeaders(headers: Record<string, string>, policy: string) {
  expect(headers["content-security-policy"]).toBe(policy);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["strict-transport-security"]).toBe("max-age=31536000");
  expect(headers.server).toBe("nginx");
}

// A router in front of the server can add a session cookie, and with it "Cache-Control:
// private". Each test starts without cookies, so this request is one the router would mark.
test("the first response sets no cookie", async ({ request }) => {
  for (const path of ["/", "/runs/index.json"]) {
    const response = await request.get(path);
    expect(response.headers()["set-cookie"], path).toBeUndefined();
    expect(response.headers()["cache-control"], path).not.toContain("private");
  }
});

test("pages are served with the document policy and are revalidated on every visit", async ({
  request,
}) => {
  const policy = await documentPolicy(request);
  for (const path of ["/", "/scenarios", "/receipts", RECEIPT, `/run/${first.scenario.id}`]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expectSecurityHeaders(response.headers(), policy);
    expect(response.headers()["cache-control"], path).toBe("no-cache");
    expect(response.headers()["content-type"], path).toBe("text/html; charset=utf-8");
  }
});

test("no page but the one that starts the app has an inline script or style", async ({
  request,
}) => {
  for (const path of ["/", "/scenarios", "/receipts", RECEIPT]) {
    const html = await (await request.get(path)).text();
    expect(html, path).not.toMatch(/<script\b(?![^>]*\bsrc\s*=)/i);
    expect(html, path).not.toMatch(/<style\b|\sstyle\s*=\s*["']/i);
  }
  expect(await documentPolicy(request)).not.toContain("unsafe");
});

test("only the verification worker's script gets the policy that allows eval", async ({
  page,
  request,
}) => {
  const scripts: string[] = [];
  page.on("response", (response) => {
    if (/\/assets\/.*\.js$/.test(response.url())) scripts.push(new URL(response.url()).pathname);
  });
  await page.goto(`/run/${first.scenario.id}`);
  await page.getByRole("button", { name: "Verify replay" }).click();
  await expect(page.getByRole("contentinfo")).toContainText("Recomputed here");

  const policy = await documentPolicy(request);
  const worker = scripts.filter((path) => /^\/assets\/verify-worker-[\w-]+\.js$/.test(path));
  expect(worker).toHaveLength(1);
  for (const path of new Set(scripts)) {
    const headers = (await request.get(path)).headers();
    expectSecurityHeaders(headers, worker.includes(path) ? WORKER_POLICY : policy);
    expect(headers["cache-control"], path).toBe("public, max-age=31536000, immutable");
  }
});

test("run files and share images are cached for five minutes", async ({ request }) => {
  for (const path of [
    "/runs/index.json",
    `/runs/${first.scenario.id}.run.json`,
    `/og/${first.scenario.id}/1.png`,
    "/og/landing.png",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expectSecurityHeaders(response.headers(), await documentPolicy(request));
    expect(response.headers()["cache-control"], path).toBe("public, max-age=300");
  }
  expect((await request.get("/runs/index.json")).headers()["content-type"]).toBe(
    "application/json; charset=utf-8",
  );
});

test("text responses are compressed when the client accepts gzip", async ({ request }) => {
  for (const path of [`/runs/${first.scenario.id}.run.json`, RECEIPT]) {
    const response = await request.get(path, { headers: { "Accept-Encoding": "gzip" } });
    expect(response.headers()["content-encoding"], path).toBe("gzip");
  }
});

test("a missing asset, run file, share image or data file is a 404 with the headers", async ({
  request,
}) => {
  for (const path of [
    "/assets/nope.js",
    "/runs/nope.run.json",
    "/og/nope/1.png",
    "/receipts/nope/1.data",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    expectSecurityHeaders(response.headers(), await documentPolicy(request));
  }
});

test("a path that is not a file gets the page that starts the app", async ({ request }) => {
  const response = await request.get("/run/nope");
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain("__reactRouterContext");
  expectSecurityHeaders(response.headers(), await documentPolicy(request));
});

test("the health check answers ok", async ({ request }) => {
  const response = await request.get("/healthz");
  expect(response.status()).toBe(200);
  expect(await response.text()).toBe("ok\n");
});

test("a redirect to a directory keeps the host the visitor used", async ({ request }) => {
  // Behind the router the pod sees its own port; an absolute redirect would name it.
  const response = await request.get("/receipts/", { maxRedirects: 0 });
  expect([200, 301]).toContain(response.status());
  const location = response.headers().location;
  if (location) expect(location.startsWith("/")).toBe(true);
});
