import { defineConfig, devices } from "@playwright/test";

const port = 4173;
const baseURL = `http://127.0.0.1:${port}`;

// Browser tests run against the fixture build's static files, served by a plain
// file server with the Content-Security-Policy that build wrote. Build first:
// `pnpm test:e2e` does both.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: `node scripts/serve-static.mjs build-fixtures/client ${port} --csp-file build-fixtures/csp/document-policy.txt`,
    url: `${baseURL}/healthz`,
    reuseExistingServer: !process.env.CI,
  },
});
