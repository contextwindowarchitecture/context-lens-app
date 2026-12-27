import { index, type RouteConfig, route } from "@react-router/dev/routes";
import { fixtureMode } from "../build-mode.ts";

export default [
  index("routes/landing.tsx"),
  route("receipts/:scenarioId/:turn", "routes/receipt.tsx"),
  route("run/:scenarioId", "routes/run.tsx"),
  // The component gallery exists only in a fixture build. A production build has no such route.
  ...(fixtureMode ? [route("dev/components", "routes/dev.components.tsx")] : []),
] satisfies RouteConfig;
