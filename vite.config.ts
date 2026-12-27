import { cpSync, createReadStream, existsSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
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

const ASSEMBLER = "@contextwindowarchitecture/assembler";
const SHIMS: Record<string, string> = {
  "node:crypto": resolve("app/features/verify/shims/node-crypto.ts"),
  "node:perf_hooks": resolve("app/features/verify/shims/node-perf-hooks.ts"),
};

/**
 * The assembler targets Node. Where it is bundled for the verification worker, its two Node imports
 * resolve to browser stand-ins. Imports from any other module are left alone.
 */
function assemblerShims(): Plugin {
  return {
    name: "context-lens:assembler-shims",
    enforce: "pre",
    resolveId(source, importer) {
      return importer?.includes(ASSEMBLER) ? SHIMS[source] : undefined;
    },
  };
}

export default defineConfig({
  plugins: [reactRouter(), assemblerShims(), ...(fixtureMode ? [fixtureRuns()] : [])],
  // The worker is a module script. A build names it assets/verify-worker-<hash>.js, the name the
  // web server matches to send the worker's own Content-Security-Policy.
  worker: { format: "es", plugins: () => [assemblerShims()] },
  // The development server must pass the assembler through the plugin above instead of pre-bundling it.
  optimizeDeps: {
    exclude: [ASSEMBLER],
    include: [`${ASSEMBLER} > ajv/dist/2020.js`, `${ASSEMBLER} > ajv-formats`],
  },
});
