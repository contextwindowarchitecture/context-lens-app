import { useEffect } from "react";
import { useRunFile } from "../features/run/hooks";
import { RunView, RunViewInvalid, RunViewLoading, RunViewNotFound } from "../features/run/RunView";
import type { Route } from "./+types/run";

export const meta: Route.MetaFunction = () => [{ title: "Run · Context Lens" }];

// This route is not prerendered: the web server answers with the fallback page and the route
// renders in the browser, where it fetches the scenario's run file.
export default function Run({ params }: Route.ComponentProps) {
  const { scenarioId } = params;
  const [state, reload] = useRunFile(scenarioId);

  const title = state.status === "ready" ? state.run.scenario.title : null;
  useEffect(() => {
    if (title !== null) document.title = `${title} · Context Lens`;
  }, [title]);

  switch (state.status) {
    case "loading":
      return <RunViewLoading title="Loading run" progress={state.progress} />;
    case "not-found":
      return <RunViewNotFound />;
    case "invalid":
      return <RunViewInvalid title="Run file not shown" error={state.error} onReload={reload} />;
    case "ready":
      // A different scenario starts from a new state.
      return <RunView key={state.url} run={state.run} runUrl={state.url} />;
  }
}
