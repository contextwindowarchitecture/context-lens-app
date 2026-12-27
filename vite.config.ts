import { cpSync, createReadStream, existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type Plugin } from "vite";
import { fixtureMode } from "./build-mode.ts";

const FIXTURES = "fixtures";

/**
 * In a fixture build, serves the files in fixtures/ at /runs/, where a production build serves
 * public/runs. The development server reads them from disk; a build copies them into the client output.
 */
function fixtureRuns(): Plugin {
  return {
    name: "context-lens:fixture-runs",
    configureServer(server) {
      server.middlewares.use("/runs", (request, response, next) => {
        // basename() keeps the lookup inside fixtures/ whatever the request path holds.
        const name = basename(decodeURIComponent((request.url ?? "").split("?")[0] ?? ""));
        const path = join(FIXTURES, name);
        if (!name.endsWith(".json") || !existsSync(path)) return next();
        response.setHeader("Content-Type", "application/json");
        createReadStream(path).pipe(response);
      });
    },
    writeBundle(options) {
      if (!options.dir || basename(options.dir) !== "client") return;
      for (const name of readdirSync(FIXTURES).filter((file) => file.endsWith(".json"))) {
        cpSync(join(FIXTURES, name), join(options.dir, "runs", name));
      }
    },
  };
}

export default defineConfig({
  plugins: [reactRouter(), ...(fixtureMode ? [fixtureRuns()] : [])],
});
