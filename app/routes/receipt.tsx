import type { RouteHandle } from "../route-handle";
import type { Route } from "./+types/receipt";

export const handle = { staticPage: true } satisfies RouteHandle;

// Runs at build time for each prerendered path. It will load the scenario's
// run file when receipts are built.
export function loader({ params }: Route.LoaderArgs) {
  return { scenarioId: params.scenarioId, turn: Number(params.turn) };
}

export const meta: Route.MetaFunction = () => [{ title: "Receipt · Context Lens" }];

// Placeholder that proves a dynamic path prerenders to a static file.
export default function Receipt({ loaderData }: Route.ComponentProps) {
  return (
    <main>
      <h1>Receipt</h1>
      <dl>
        <dt>Scenario</dt>
        <dd data-testid="scenario-id">{loaderData.scenarioId}</dd>
        <dt>Turn</dt>
        <dd data-testid="turn">{loaderData.turn}</dd>
      </dl>
    </main>
  );
}
