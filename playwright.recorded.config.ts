import { defineConfig, devices } from "@playwright/test";

const port = 4174;
const viewport = { width: 1440, height: 900 };
const VERIFICATION = /recorded\/verify.*\.spec\.ts$/;

// The browser tests that hold for the recorded run files, against the production build.
//
// By default the build in build/client is served by the test file server with the policies the
// build wrote: `pnpm test:recorded` builds first. With CONTEXT_LENS_BASE_URL set, the tests run
// against a server that is already up, such as the container image, and the tests of the web
// server's own headers run too.
const external = process.env.CONTEXT_LENS_BASE_URL;
const baseURL = external ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "tests",
  // The page tests read their expected values from the served run files, so they hold for any
  // set of run files. The run view's fixture tests do not; tests/recorded replaces them here.
  testMatch: ["recorded/**/*.spec.ts", "e2e/pages.spec.ts", "e2e/static-site.spec.ts"],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  // A failed test leaves a trace with its network requests in test-results/.
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport } },
    { name: "firefox", testMatch: VERIFICATION, use: { ...devices["Desktop Firefox"], viewport } },
    { name: "webkit", testMatch: VERIFICATION, use: { ...devices["Desktop Safari"], viewport } },
  ],
  ...(external
    ? {}
    : {
        webServer: {
          command: `node scripts/serve-static.mjs build/client ${port} --csp-file build/csp/document-policy.txt --worker-csp-file build/csp/worker-policy.txt`,
          url: `${baseURL}/healthz`,
          reuseExistingServer: !process.env.CI,
        },
      }),
});
