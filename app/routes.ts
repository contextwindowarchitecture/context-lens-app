import { index, type RouteConfig, route } from "@react-router/dev/routes";
import { fixtureMode, listTurns } from "../build-mode.ts";

// A route with a build-time loader must have a prerendered path. With no run files there is no
// turn to prerender, so the two routes that show one turn are left out. Their types are
// generated in fixture mode, which is how `pnpm typecheck` runs.
const hasTurns = listTurns().length > 0;

export default [
  index("routes/landing.tsx"),
  route("scenarios", "routes/scenarios.tsx"),
  route("receipts", "routes/receipts.tsx"),
  // Captured as pictures by scripts/build-share-images.mjs, which then removes the pages.
  route("share/landing", "routes/share.landing.tsx"),
  ...(hasTurns
    ? [
        route("receipts/:scenarioId/:turn", "routes/receipt.tsx"),
        route("share/:scenarioId/:turn", "routes/share.tsx"),
      ]
    : []),
  route("run/:scenarioId", "routes/run.tsx"),
  // The component gallery exists only in a fixture build. A production build has no such route.
  ...(fixtureMode ? [route("dev/components", "routes/dev.components.tsx")] : []),
] satisfies RouteConfig;
