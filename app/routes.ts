import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/landing.tsx"),
  route("receipts/:scenarioId/:turn", "routes/receipt.tsx"),
  route("run/:scenarioId", "routes/run.tsx"),
] satisfies RouteConfig;
