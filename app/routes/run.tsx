import { createAssembler } from "../features/verify/assemble-client";
import type { Route } from "./+types/run";

export const meta: Route.MetaFunction = () => [{ title: "Run · Context Lens" }];

// Placeholder for the run view. This route is not prerendered: the web server
// answers with the fallback page and the route renders in the browser.
export default function Run({ params }: Route.ComponentProps) {
  return (
    <main>
      <h1>Run</h1>
      <p data-testid="scenario-id">{params.scenarioId}</p>
      <button type="button" onClick={() => createAssembler()}>
        Verify replay
      </button>
    </main>
  );
}
